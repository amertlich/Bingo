using System.Net;
using System.Net.Http.Json;
using Bingo.Api.Auth;
using Bingo.Api.Endpoints;
using Bingo.Api.Goals;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Bingo.Api.Tests;

public class HouseholdCreationTests
{
    private const string Code = "246810";

    private static object NewHousehold(string code, string name = "Rivera household", string pin = "4321") => new
    {
        creationCode = code,
        householdName = name,
        householdPin = "8765",
        firstName = "Ana",
        lastName = "Rivera",
        pin,
    };

    [Fact]
    public async Task Creating_households_is_off_until_a_code_is_set()
    {
        using var app = new BingoApp();
        var client = app.CreateClient();

        var card = await client.GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.False(card!.CanCreateHouseholds);
        var attempt = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.NotFound, attempt.StatusCode);
    }

    [Fact]
    public async Task A_code_that_is_not_six_digits_leaves_it_off()
    {
        using var app = new BingoApp().WithCreationCode("1234");
        var card = await app.CreateClient().GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.False(card!.CanCreateHouseholds);
    }

    [Fact]
    public async Task The_right_code_creates_the_household_and_signs_its_first_person_in()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();
        Assert.True((await client.GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions))!.CanCreateHouseholds);

        var created = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var session = await created.Content.ReadFromJsonAsync<SessionInfo>();
        Assert.Equal("person", session!.Kind);
        Assert.Equal("Ana Rivera", session.DisplayName);

        // Signed in already, and on a card of their own.
        var household = await BingoApp.ReadHouseholdAsync(await client.GetAsync("/api/household"));
        Assert.Equal("Rivera household", household.Name);
        Assert.Equal("Ana", Assert.Single(household.Members).FirstName);

        // Both PINs work from another device, and the name search now finds them.
        var other = app.CreateClient();
        var found = await other.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=ana%20rivera");
        Assert.Equal(["Ana Rivera", "Rivera household"], found!.Select(f => f.Name));
        var asPerson = await other.PostAsJsonAsync("/api/session", new { kind = "person", id = session.PersonId, pin = "4321" });
        Assert.Equal(HttpStatusCode.OK, asPerson.StatusCode);
        var asHousehold = await other.PostAsJsonAsync("/api/session", new { kind = "household", id = session.HouseholdId, pin = "8765" });
        Assert.Equal(HttpStatusCode.OK, asHousehold.StatusCode);
    }

    [Fact]
    public async Task The_code_takes_down_any_message_and_leaves_the_act_counted()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        await app.SeedAsync();
        var marta = await app.SignedInAsAsync("Marta", "0385");
        await marta.PostAsJsonAsync($"/api/people/{await app.PersonIdAsync("Marta")}/messages/acts", new { text = "Raked leaves" });

        // The code is what counts, not being signed in.
        var client = app.CreateClient();
        async Task<PublicMessage[]> Messages() => (await client.GetFromJsonAsync<PublicMessages>("/api/goals/acts/messages"))!.Messages;
        var path = $"/api/messages/{(await Messages()).Single().Id}/takedown";

        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync(path, new { code = "111111" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await marta.PostAsJsonAsync(path, new { })).StatusCode);
        Assert.Single(await Messages());

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync(path, new { code = Code })).StatusCode);
        Assert.Empty(await Messages());
        var stats = await client.GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(1, stats!.Goals["acts"].Total);
    }

    [Fact]
    public async Task Guessing_the_code_on_messages_pauses_it_everywhere()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();
        for (var i = 0; i < HouseholdCreation.WrongCodesPerAddress; i++)
            await client.PostAsJsonAsync("/api/messages/1/takedown", new { code = "111111" });

        Assert.Equal(HttpStatusCode.TooManyRequests, (await client.PostAsJsonAsync("/api/messages/1/takedown", new { code = Code })).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await client.PostAsJsonAsync("/api/households", NewHousehold(Code))).StatusCode);
    }

    [Fact]
    public async Task Messages_cannot_be_taken_down_until_a_code_is_set()
    {
        using var app = new BingoApp();
        Assert.Equal(HttpStatusCode.NotFound, (await app.CreateClient().PostAsJsonAsync("/api/messages/1/takedown", new { code = Code })).StatusCode);
    }

    [Fact]
    public async Task A_wrong_code_creates_nothing()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();

        var attempt = await client.PostAsJsonAsync("/api/households", NewHousehold("000000"));
        Assert.Equal(HttpStatusCode.Forbidden, attempt.StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=ana%20rivera"))!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/household")).StatusCode);
    }

    [Fact]
    public async Task Repeated_wrong_codes_pause_that_visitor_even_for_the_right_code()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();

        for (var i = 0; i < HouseholdCreation.WrongCodesPerAddress; i++)
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/households", NewHousehold("111111"))).StatusCode);

        var paused = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.TooManyRequests, paused.StatusCode);

        app.Clock.Now += HouseholdCreation.PauseDuration + TimeSpan.FromSeconds(1);
        var later = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.OK, later.StatusCode);
    }

    private static HouseholdCreation Creation(TestClock clock) => new(
        new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Bingo:HouseholdCreationCode"] = Code }).Build(),
        clock);

    [Fact]
    public void One_visitors_wrong_codes_do_not_shut_out_another()
    {
        var creation = Creation(new TestClock());
        for (var i = 0; i < HouseholdCreation.WrongCodesPerAddress; i++)
            Assert.Equal(CreationCodeCheck.Wrong, creation.Check("111111", "203.0.113.1"));

        Assert.Equal(CreationCodeCheck.Paused, creation.Check(Code, "203.0.113.1"));
        Assert.Equal(CreationCodeCheck.Ok, creation.Check(Code, "203.0.113.2"));
    }

    [Fact]
    public void Wrong_codes_from_many_addresses_pause_creation_for_everyone()
    {
        var creation = Creation(new TestClock());
        for (var i = 0; i < HouseholdCreation.WrongCodesOverall; i++)
            Assert.Equal(CreationCodeCheck.Wrong, creation.Check("111111", $"203.0.113.{i}"));

        Assert.Equal(CreationCodeCheck.Paused, creation.Check(Code, "198.51.100.7"));
    }

    [Fact]
    public void Old_mistakes_are_forgotten()
    {
        var clock = new TestClock();
        var creation = Creation(clock);
        for (var i = 0; i < HouseholdCreation.WrongCodesPerAddress - 1; i++) creation.Check("111111", "203.0.113.1");

        clock.Now += HouseholdCreation.CountingWindow + TimeSpan.FromMinutes(1);
        Assert.Equal(CreationCodeCheck.Wrong, creation.Check("111111", "203.0.113.1"));
        Assert.Equal(CreationCodeCheck.Ok, creation.Check(Code, "203.0.113.1"));
    }

    [Fact]
    public async Task The_ward_list_import_never_adds_to_a_household_made_in_the_app()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/households", NewHousehold(Code))).StatusCode);

        // A later list has a different family under the same household name.
        using var scope = app.Services.CreateScope();
        var importer = scope.ServiceProvider.GetRequiredService<Bingo.Api.Import.CsvImporter>();
        var result = await importer.ImportAsync(
            "Household,Pin\nRivera household,1111\nOkafor household,3333\n",
            "Household,FirstName,LastName,Pin\nRivera household,Luis,Rivera,0101\nOkafor household,Grace,Okafor,0590\n");

        Assert.Equal(1, result.HouseholdsAdded);
        Assert.Equal(1, result.PeopleAdded);
        Assert.Contains(result.Problems, p => p.Contains("Rivera household") && p.Contains("created in the app"));
        var household = await BingoApp.ReadHouseholdAsync(await client.GetAsync("/api/household"));
        Assert.Equal("Ana", Assert.Single(household.Members).FirstName);
    }

    [Fact]
    public async Task A_household_name_already_in_use_and_a_bad_pin_are_refused()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        await app.SeedAsync();
        var client = app.CreateClient();

        var taken = await client.PostAsJsonAsync("/api/households", NewHousehold(Code, name: "JENSEN household"));
        Assert.Equal(HttpStatusCode.BadRequest, taken.StatusCode);
        var badPin = await client.PostAsJsonAsync("/api/households", NewHousehold(Code, pin: "12"));
        Assert.Equal(HttpStatusCode.BadRequest, badPin.StatusCode);
    }
}
