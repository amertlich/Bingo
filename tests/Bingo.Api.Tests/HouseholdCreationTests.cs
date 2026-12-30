using System.Net;
using System.Net.Http.Json;
using Bingo.Api.Auth;
using Bingo.Api.Endpoints;
using Bingo.Api.Goals;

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
    public async Task Repeated_wrong_codes_pause_creation_even_for_the_right_code()
    {
        using var app = new BingoApp().WithCreationCode(Code);
        var client = app.CreateClient();

        for (var i = 0; i < HouseholdCreation.WrongCodesBeforePause; i++)
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/households", NewHousehold("111111"))).StatusCode);

        var paused = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.TooManyRequests, paused.StatusCode);

        app.Clock.Now += HouseholdCreation.PauseDuration + TimeSpan.FromSeconds(1);
        var later = await client.PostAsJsonAsync("/api/households", NewHousehold(Code));
        Assert.Equal(HttpStatusCode.OK, later.StatusCode);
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
