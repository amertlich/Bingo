using System.Net;
using System.Net.Http.Json;
using Bingo.Api.Auth;
using Bingo.Api.Endpoints;
using Bingo.Api.Goals;

namespace Bingo.Api.Tests;

public class ApiTests : IAsyncLifetime
{
    private readonly BingoApp _app = new();

    public Task InitializeAsync() => _app.SeedAsync();

    public Task DisposeAsync()
    {
        _app.Dispose();
        return Task.CompletedTask;
    }

    [Fact]
    public async Task Card_and_stats_are_public()
    {
        var client = _app.CreateClient();
        var card = await client.GetFromJsonAsync<CardDefinition>("/api/card", GoalCatalog.JsonOptions);
        Assert.Equal(25, card!.Grid.Length);
        Assert.Contains(card.Goals, g => g.Id == "bom" && g.Kind == GoalKind.Checklist);

        var stats = await client.GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.TotalHouseholds);
        Assert.Equal(0, stats.HouseholdsTakingPart);
    }

    [Fact]
    public async Task Directory_only_answers_once_two_letters_are_typed()
    {
        var client = _app.CreateClient();
        Assert.Empty((await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=J"))!);

        var matches = await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=jens");
        Assert.Equal(["Jensen household", "Jensen, Marta", "Jensen, Sam"], matches!.Select(m => m.Name));
        Assert.Empty((await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=%25%25"))!);
    }

    [Fact]
    public async Task The_household_card_needs_a_session()
    {
        var response = await _app.CreateClient().GetAsync("/api/household");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task A_wrong_pin_is_refused_and_five_in_a_row_lock_the_card()
    {
        var client = _app.CreateClient();
        var marta = await _app.PersonIdAsync("Marta");

        for (var i = 0; i < PinService.MaxAttempts; i++)
        {
            var wrong = await client.PostAsJsonAsync("/api/session", new { kind = "person", id = marta, pin = "9999" });
            Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        }

        var locked = await client.PostAsJsonAsync("/api/session", new { kind = "person", id = marta, pin = "0385" });
        Assert.Equal(HttpStatusCode.TooManyRequests, locked.StatusCode);
    }

    [Fact]
    public async Task A_person_can_sign_in_and_see_their_whole_household()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");

        var session = await client.GetFromJsonAsync<SessionInfo>("/api/session");
        Assert.Equal("person", session!.Kind);
        Assert.Equal("Marta Jensen", session.DisplayName);

        var household = await BingoApp.ReadHouseholdAsync(await client.GetAsync("/api/household"));
        Assert.Equal("Jensen household", household.Name);
        Assert.Equal(["Sam", "Marta"], household.Members.Select(m => m.FirstName));
    }

    [Fact]
    public async Task One_member_finishing_a_space_fills_it_for_the_household()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/hunt", new { done = true }));

        Assert.Equal([marta], household.FinishedBy["hunt"]);
        Assert.Equal(1, household.DoneCount);
        Assert.True(household.Members.Single(m => m.Id == marta).Progress["hunt"].Done);
        Assert.False(household.Members.Single(m => m.FirstName == "Sam").Progress["hunt"].Done);

        household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/hunt", new { done = false }));
        Assert.Empty(household.FinishedBy["hunt"]);
    }

    [Fact]
    public async Task A_household_member_can_mark_for_another_member_but_not_for_another_household()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var sam = await _app.PersonIdAsync("Sam");
        var grace = await _app.PersonIdAsync("Grace");

        var forSam = await client.PutAsJsonAsync($"/api/people/{sam}/progress/clean", new { done = true });
        Assert.Equal(HttpStatusCode.OK, forSam.StatusCode);

        var forGrace = await client.PutAsJsonAsync($"/api/people/{grace}/progress/clean", new { done = true });
        Assert.Equal(HttpStatusCode.NotFound, forGrace.StatusCode);
    }

    [Fact]
    public async Task Checklists_and_counters_keep_per_person_progress()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        await client.PutAsJsonAsync($"/api/people/{marta}/progress/bom", new { item = "1 Nephi", done = true });
        await client.PutAsJsonAsync($"/api/people/{marta}/progress/gospel", new { item = "Mark", done = true });
        await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = 3 });
        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = -1 }));

        var progress = household.Members.Single(m => m.Id == marta).Progress;
        Assert.False(progress["bom"].Done);
        Assert.Equal(["1 Nephi"], progress["bom"].Items);
        Assert.True(progress["gospel"].Done);
        Assert.Equal(2, progress["acts"].Count);

        var unknownItem = await client.PutAsJsonAsync($"/api/people/{marta}/progress/bom", new { item = "Not a book", done = true });
        Assert.Equal(HttpStatusCode.BadRequest, unknownItem.StatusCode);
    }

    [Fact]
    public async Task Ward_totals_count_completion_per_household_and_counts_per_person()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");
        var sam = await _app.PersonIdAsync("Sam");

        foreach (var person in new[] { marta, sam })
        {
            await client.PutAsJsonAsync($"/api/people/{person}/progress/gospel", new { item = "Mark", done = true });
            await client.PutAsJsonAsync($"/api/people/{person}/progress/acts", new { delta = 2 });
        }

        var stats = await _app.CreateClient().GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(1, stats!.HouseholdsTakingPart);
        Assert.Equal(1, stats.Goals["gospel"].HouseholdsDone);
        Assert.Equal(2, stats.Goals["gospel"].PeopleDone);
        Assert.Equal(2, stats.Goals["gospel"].Items!["Mark"]);
        Assert.Equal(4, stats.Goals["acts"].Total);
        Assert.Equal(2, stats.SpacesFinished);
    }

    [Fact]
    public async Task A_household_can_add_someone_who_then_signs_in_with_their_own_pin()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");

        var household = await BingoApp.ReadHouseholdAsync(
            await client.PostAsJsonAsync("/api/household/members", new { firstName = "Eli", pin = "0611" }));
        var eli = household.Members.Single(m => m.FirstName == "Eli");
        Assert.Equal("Jensen", eli.LastName);

        var twice = await client.PostAsJsonAsync("/api/household/members", new { firstName = "Eli", pin = "0611" });
        Assert.Equal(HttpStatusCode.BadRequest, twice.StatusCode);

        var eliClient = _app.CreateClient();
        var signIn = await eliClient.PostAsJsonAsync("/api/session", new { kind = "person", id = eli.Id, pin = "0611" });
        Assert.Equal(HttpStatusCode.OK, signIn.StatusCode);
    }

    [Fact]
    public async Task Changing_a_pin_replaces_the_old_one()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/pin", new { pin = "12" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync("/api/pin", new { pin = "2468" })).StatusCode);

        var fresh = _app.CreateClient();
        var oldPin = await fresh.PostAsJsonAsync("/api/session", new { kind = "person", id = marta, pin = "0385" });
        Assert.Equal(HttpStatusCode.Unauthorized, oldPin.StatusCode);
        var newPin = await fresh.PostAsJsonAsync("/api/session", new { kind = "person", id = marta, pin = "2468" });
        Assert.Equal(HttpStatusCode.OK, newPin.StatusCode);
    }

    [Fact]
    public async Task A_household_pin_opens_the_household_card_only()
    {
        var client = _app.CreateClient();
        var id = await _app.HouseholdIdAsync("Jensen household");
        var signIn = await client.PostAsJsonAsync("/api/session", new { kind = "household", id, pin = "1111" });
        var session = await signIn.Content.ReadFromJsonAsync<SessionInfo>();

        Assert.Equal("household", session!.Kind);
        Assert.Null(session.PersonId);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/household")).StatusCode);

        await client.DeleteAsync("/api/session");
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/session")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/household")).StatusCode);
    }

    [Fact]
    public async Task Importing_the_same_list_again_adds_nothing()
    {
        await _app.SeedAsync();
        var stats = await _app.CreateClient().GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.TotalHouseholds);
    }
}
