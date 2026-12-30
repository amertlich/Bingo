using System.Net.Http.Json;
using Bingo.Api.Data;
using Bingo.Api.Goals;
using Bingo.Api.Import;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bingo.Api.Tests;

/// <summary>A clock the tests set, so opening and closing dates can be crossed.</summary>
public sealed class TestClock : TimeProvider
{
    /// <summary>Midsummer 2027 by default: every dated space on the card is open.</summary>
    public DateTimeOffset Now { get; set; } = new(2027, 6, 1, 18, 0, 0, TimeSpan.Zero);

    public override DateTimeOffset GetUtcNow() => Now;

    /// <summary>Sets the clock to noon in Utah on the given day.</summary>
    public void GoTo(int year, int month, int day) => Now = new DateTimeOffset(year, month, day, 18, 0, 0, TimeSpan.Zero);
}

/// <summary>The real app on a throwaway data folder, seeded with a small ward.</summary>
public sealed class BingoApp : WebApplicationFactory<Program>
{
    public const string Households = """
        Household,Pin
        Jensen household,1111
        Okafor household,3333
        """;

    public const string People = """
        Household,FirstName,LastName,Pin
        Jensen household,Sam,Jensen,0379
        Jensen household,Marta,Jensen,0385
        Okafor household,Grace,Okafor,0590
        """;

    public TestClock Clock { get; } = new();

    private readonly string _dataDirectory = Path.Combine(Path.GetTempPath(), "bingo-tests-" + Guid.NewGuid().ToString("N"));

    /// <summary>
    /// Puts the ward list in the app's import folder before it starts, the way it arrives on the
    /// server, under file names whose case does not match what the app looks for.
    /// </summary>
    public BingoApp WithWardListWaiting()
    {
        var import = Path.Combine(_dataDirectory, "import");
        Directory.CreateDirectory(import);
        File.WriteAllText(Path.Combine(import, "Households.CSV"), Households);
        File.WriteAllText(Path.Combine(import, "People.csv"), People);
        return this;
    }

    private string? _creationCode;

    /// <summary>Turns on creating households, with this as the creation code.</summary>
    public BingoApp WithCreationCode(string code)
    {
        _creationCode = code;
        return this;
    }

    public BingoApp()
    {
        // The session cookie is Secure outside development, so talk to the app over https.
        ClientOptions.BaseAddress = new Uri("https://localhost");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("Bingo:DataDirectory", _dataDirectory);
        builder.UseSetting("Bingo:SearchesPerMinute", "100000");
        builder.UseSetting("Bingo:SignInsPerMinute", "100000");
        if (_creationCode is not null) builder.UseSetting("Bingo:HouseholdCreationCode", _creationCode);
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Clock);
        });
    }

    public async Task SeedAsync()
    {
        using var scope = Services.CreateScope();
        var result = await scope.ServiceProvider.GetRequiredService<CsvImporter>().ImportAsync(Households, People);
        Assert.Empty(result.Problems);
    }

    public async Task<int> HouseholdCountAsync()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
        return await Task.FromResult(db.Households.Count());
    }

    public async Task<int> PersonIdAsync(string firstName)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
        return await Task.FromResult(db.People.Single(p => p.FirstName == firstName).Id);
    }

    public async Task<int> HouseholdIdAsync(string name)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
        return await Task.FromResult(db.Households.Single(h => h.Name == name).Id);
    }

    public async Task<string?> JournalModeAsync()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
        await db.Database.OpenConnectionAsync();
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "PRAGMA journal_mode;";
        return await command.ExecuteScalarAsync() as string;
    }

    /// <summary>A client with its own cookie jar, signed in as one person.</summary>
    public async Task<HttpClient> SignedInAsAsync(string firstName, string pin)
    {
        var client = CreateClient();
        var response = await client.PostAsJsonAsync("/api/session", new { kind = "person", id = await PersonIdAsync(firstName), pin });
        response.EnsureSuccessStatusCode();
        return client;
    }

    public static async Task<HouseholdView> ReadHouseholdAsync(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<HouseholdView>(GoalCatalog.JsonOptions))!;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { Directory.Delete(_dataDirectory, recursive: true); } catch (IOException) { }
    }
}
