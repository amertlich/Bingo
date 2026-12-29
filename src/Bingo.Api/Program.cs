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
    });
builder.Services.AddAuthorization();

builder.Services.ConfigureHttpJsonOptions(options =>
{
    foreach (var converter in GoalCatalog.JsonOptions.Converters) options.SerializerOptions.Converters.Add(converter);
});

// Slows down anyone walking the name search or guessing PINs across many names.
// The per-name lockout in PinService is the stronger guard for a single card.
var lookupsPerMinute = builder.Configuration.GetValue("Bingo:LookupsPerMinute", 60);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy(RateLimits.Lookups, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = lookupsPerMinute, Window = TimeSpan.FromMinutes(1) }));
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
    await db.Database.MigrateAsync();
    // EF Core switches new databases to WAL, which is unreliable on the network share App Service
    // gives us. The rollback journal is slower but safe there.
    await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=DELETE;");

    var importDirectory = app.Configuration["Bingo:ImportDirectory"] is { Length: > 0 } configured
        ? Path.GetFullPath(configured, app.Environment.ContentRootPath)
        : Path.Combine(dataDirectory, "import");
    var householdsCsv = Path.Combine(importDirectory, CsvImporter.HouseholdsFile);
    var peopleCsv = Path.Combine(importDirectory, CsvImporter.PeopleFile);
    if (File.Exists(householdsCsv) && File.Exists(peopleCsv))
    {
        var importer = scope.ServiceProvider.GetRequiredService<CsvImporter>();
        var result = await importer.ImportAsync(await File.ReadAllTextAsync(householdsCsv), await File.ReadAllTextAsync(peopleCsv));
        app.Logger.LogInformation("Ward list import from {Directory}: {Households} households and {People} people added.",
            importDirectory, result.HouseholdsAdded, result.PeopleAdded);
        foreach (var problem in result.Problems) app.Logger.LogWarning("Ward list import: {Problem}", problem);
    }
}

app.UseForwardedHeaders();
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
