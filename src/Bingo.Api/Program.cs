using System.Threading.RateLimiting;
using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Endpoints;
using Bingo.Api.Goals;
using Bingo.Api.Import;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Everything that must survive a deploy lives in one folder: the database, the cookie keys
// and any CSVs waiting to be imported. On Azure App Service that is under /home, the only
// disk that persists.
var dataDirectory = ResolveDataDirectory(builder.Configuration, builder.Environment);
Directory.CreateDirectory(dataDirectory);

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton(GoalCatalog.Load(Path.Combine(builder.Environment.ContentRootPath, "goals.json")));
builder.Services.AddSingleton<PinService>();
builder.Services.AddScoped<CardService>();
builder.Services.AddScoped<CsvImporter>();

builder.Services.AddDbContext<BingoDb>(options =>
    options.UseSqlite($"Data Source={Path.Combine(dataDirectory, "bingo.db")};Default Timeout=30"));

builder.Services.AddDataProtection()
    .SetApplicationName("Bingo")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDirectory, "keys")));

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "bingo";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromDays(90);
        options.SlidingExpiration = true;
        // This is an API: answer with a status code instead of redirecting to a login page.
        options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
        options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        options.Events.OnValidatePrincipal = SessionEndpoints.ValidateAsync;
    });
builder.Services.AddAuthorization();

builder.Services.ConfigureHttpJsonOptions(options =>
{
    foreach (var converter in GoalCatalog.JsonOptions.Converters) options.SerializerOptions.Converters.Add(converter);
});

// Slows down anyone walking the name search or guessing PINs across many names.
// The per-name lockout in PinService is the stronger guard for a single card.
var searchesPerMinute = builder.Configuration.GetValue("Bingo:SearchesPerMinute", 600);
var signInsPerMinute = builder.Configuration.GetValue("Bingo:SignInsPerMinute", 120);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    AddPerAddressLimit(options, RateLimits.Search, searchesPerMinute);
    AddPerAddressLimit(options, RateLimits.SignIn, signInsPerMinute);
});

// App Service terminates TLS and forwards the caller's address; trust the nearest proxy only.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<BingoDb>();

    // EF Core puts a database it creates into WAL mode, which is unreliable on the network share
    // App Service gives us. Opening the connection first creates the file, so EF finds a database
    // that already exists and leaves the journal alone; the rollback journal is slower but safe there.
    await db.Database.OpenConnectionAsync();
    await SetRollbackJournalAsync(db);
    await db.Database.MigrateAsync();
    var journalMode = await SetRollbackJournalAsync(db);
    await db.Database.CloseConnectionAsync();
    if (!string.Equals(journalMode, "delete", StringComparison.OrdinalIgnoreCase))
        app.Logger.LogError("The database is in {JournalMode} journal mode and could not be switched to the rollback journal. On a network share this risks locking errors.", journalMode);

    var importDirectory = app.Configuration["Bingo:ImportDirectory"] is { Length: > 0 } configured
        ? Path.GetFullPath(configured, app.Environment.ContentRootPath)
        : Path.Combine(dataDirectory, "import");
    // The folder is created so there is somewhere obvious to put the files, and the names are matched
    // without regard to case: "Households.csv" is a different file from "households.csv" on Linux.
    Directory.CreateDirectory(importDirectory);
    var waiting = Directory.EnumerateFiles(importDirectory).ToList();
    string? Find(string name) => waiting.FirstOrDefault(f => string.Equals(Path.GetFileName(f), name, StringComparison.OrdinalIgnoreCase));
    var householdsCsv = Find(CsvImporter.HouseholdsFile);
    var peopleCsv = Find(CsvImporter.PeopleFile);
    if (householdsCsv is not null && peopleCsv is not null)
    {
        var importer = scope.ServiceProvider.GetRequiredService<CsvImporter>();
        var result = await importer.ImportAsync(await File.ReadAllTextAsync(householdsCsv), await File.ReadAllTextAsync(peopleCsv));
        app.Logger.LogInformation("Ward list import from {Directory}: {Households} households and {People} people added.",
            importDirectory, result.HouseholdsAdded, result.PeopleAdded);
        foreach (var problem in result.Problems) app.Logger.LogWarning("Ward list import: {Problem}", problem);
    }
    else if (waiting.Count > 0)
    {
        // Say what was found, so a misnamed file is obvious from the log alone.
        app.Logger.LogWarning("Ward list import: nothing imported. {Directory} needs both {HouseholdsFile} and {PeopleFile} but holds: {Found}.",
            importDirectory, CsvImporter.HouseholdsFile, CsvImporter.PeopleFile, string.Join(", ", waiting.Select(Path.GetFileName)));
    }
    else
    {
        app.Logger.LogInformation("Ward list import: no files waiting in {Directory}.", importDirectory);
    }
}

// App Service's Linux images can add this middleware themselves (ASPNETCORE_FORWARDEDHEADERS_ENABLED).
// It must run once only: a second pass would take a caller-supplied X-Forwarded-For entry as the
// address, and the per-address limits could then be dodged by changing that header.
if (!app.Configuration.GetValue("ForwardedHeaders_Enabled", false)) app.UseForwardedHeaders();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

var api = app.MapGroup("/api");
api.MapPublicEndpoints();
api.MapSessionEndpoints();
api.MapHouseholdEndpoints();
api.MapFallback(() => Results.NotFound());

// Every other path is a page of the React app.
app.MapFallbackToFile("index.html");

app.Run();

static void AddPerAddressLimit(Microsoft.AspNetCore.RateLimiting.RateLimiterOptions options, string policy, int perMinute) =>
    options.AddPolicy(policy, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) }));

static async Task<string?> SetRollbackJournalAsync(BingoDb db)
{
    await using var command = db.Database.GetDbConnection().CreateCommand();
    command.CommandText = "PRAGMA journal_mode=DELETE;";
    return await command.ExecuteScalarAsync() as string;
}

static string ResolveDataDirectory(IConfiguration configuration, IHostEnvironment environment)
{
    if (configuration["Bingo:DataDirectory"] is { Length: > 0 } configured)
        return Path.GetFullPath(configured, environment.ContentRootPath);

    var home = Environment.GetEnvironmentVariable("HOME");
    var onAppService = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBSITE_SITE_NAME"));
    return onAppService && !string.IsNullOrEmpty(home)
        ? Path.Combine(home, "data", "bingo")
        : Path.Combine(environment.ContentRootPath, "App_Data");
}

public partial class Program;
