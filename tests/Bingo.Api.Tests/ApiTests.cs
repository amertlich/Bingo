using System.Net;
using System.Net.Http.Json;
using Bingo.Api.Auth;
using Bingo.Api.Data;
using Bingo.Api.Endpoints;
using Bingo.Api.Goals;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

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
        var card = await client.GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.Equal(25, card!.Grid.Length);
        Assert.Contains(card.Goals, g => g.Id == "bom" && g.Kind == GoalKind.Checklist);

        var stats = await client.GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(0, stats!.HouseholdsTakingPart);

        // The size of the ward list is not public: the totals say how many households have done
        // something, never out of how many.
        var json = await client.GetStringAsync("/api/stats");
        Assert.DoesNotContain("totalHouseholds", json, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task The_name_search_needs_a_first_and_last_name()
    {
        var client = _app.CreateClient();
        foreach (var partial in new[] { "", "J", "jens", "jensen", "marta", "%25%25 %25%25", "a e" })
            Assert.Empty((await client.GetFromJsonAsync<DirectoryEntry[]>($"/api/directory?q={partial}"))!);
    }

    [Theory]
    [InlineData("Marta Jensen")]
    [InlineData("jensen marta")]
    [InlineData("Jensen, Marta")]
    [InlineData("  MARTA   JENSEN ")]
    [InlineData("mart jensen")]
    [InlineData("Marta Lee Jensen")]
    public async Task The_name_search_finds_a_person_however_the_name_is_typed(string typed)
    {
        var found = await _app.CreateClient().GetFromJsonAsync<DirectoryEntry[]>($"/api/directory?q={Uri.EscapeDataString(typed)}");

        // The person, with their household beside the name, then the household itself.
        Assert.Equal(["Marta Jensen", "Jensen household"], found!.Select(f => f.Name));
        Assert.Equal(["person", "household"], found.Select(f => f.Kind));
        Assert.Equal("Jensen household", found[0].Detail);
    }

    [Fact]
    public async Task The_name_search_does_not_list_the_rest_of_a_family()
    {
        var found = await _app.CreateClient().GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=sam%20jensen");
        Assert.DoesNotContain(found!, f => f.Name.Contains("Marta"));
        Assert.Single(found!, f => f.Kind == "person");
    }

    [Fact]
    public async Task A_household_is_found_by_its_exact_name()
    {
        var client = _app.CreateClient();
        var found = await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=HOUSEHOLD%20jensen");
        Assert.Equal(["Jensen household"], found!.Select(f => f.Name));
        Assert.Empty((await client.GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=jensen%20house"))!);
    }

    [Fact]
    public async Task The_running_build_can_be_read()
    {
        var version = await _app.CreateClient().GetFromJsonAsync<Dictionary<string, string>>("/api/version");
        Assert.False(string.IsNullOrWhiteSpace(version!["version"]));
    }

    [Fact]
    public async Task The_household_card_needs_a_session()
    {
        var response = await _app.CreateClient().GetAsync("/api/household");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task A_wrong_pin_is_refused_and_repeated_ones_lock_the_card()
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

        // Two books of the Book of Mormon finish its space.
        household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/bom", new { item = "Alma", done = true }));
        Assert.True(household.Members.Single(m => m.Id == marta).Progress["bom"].Done);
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
    public async Task Attempts_that_arrive_together_are_each_counted_toward_the_lock()
    {
        var client = _app.CreateClient();
        var marta = await _app.PersonIdAsync("Marta");

        var guesses = Enumerable.Range(0, 20).Select(i =>
            client.PostAsJsonAsync("/api/session", new { kind = "person", id = marta, pin = (9000 + i).ToString() }));
        var statuses = (await Task.WhenAll(guesses)).Select(r => r.StatusCode).ToList();

        Assert.Equal(PinService.MaxAttempts, statuses.Count(s => s == HttpStatusCode.Unauthorized));
        Assert.Equal(20 - PinService.MaxAttempts, statuses.Count(s => s == HttpStatusCode.TooManyRequests));
    }

    [Fact]
    public async Task Taps_that_arrive_together_are_all_counted()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        var taps = Enumerable.Range(0, 8).Select(_ =>
            client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = 1 }));
        var doubleTap = Enumerable.Range(0, 2).Select(_ =>
            client.PutAsJsonAsync($"/api/people/{marta}/progress/hunt", new { done = true }));
        var responses = await Task.WhenAll(taps.Concat(doubleTap));
        Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));

        var household = await BingoApp.ReadHouseholdAsync(await client.GetAsync("/api/household"));
        var progress = household.Members.Single(m => m.Id == marta).Progress;
        Assert.Equal(8, progress["acts"].Count);
        Assert.True(progress["hunt"].Done);
    }

    [Fact]
    public async Task A_counter_never_goes_below_zero()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = 1 });
        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = -5 }));

        var acts = household.Members.Single(m => m.Id == marta).Progress["acts"];
        Assert.Equal(0, acts.Count);
        Assert.False(acts.Done);
        Assert.Empty(household.FinishedBy["acts"]);
    }

    [Fact]
    public async Task A_message_adds_an_act_and_shows_a_name_only_when_asked()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        await client.PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "  Shoveled\na   walk ", showName = false });
        var household = await BingoApp.ReadHouseholdAsync(
            await client.PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "Took dinner over", showName = true }));

        var member = household.Members.Single(m => m.Id == marta);
        Assert.Equal(2, member.Progress["acts"].Count);
        Assert.Equal(["Took dinner over", "Shoveled a walk"], member.Messages.Select(m => m.Text));

        // Someone signed in, in any household, sees the name that was offered and never a full name.
        var grace = await _app.SignedInAsAsync("Grace", "0590");
        var forGrace = await grace.GetFromJsonAsync<PublicMessages>("/api/goals/acts/messages");
        Assert.True(forGrace!.ShowsNames);
        Assert.Equal([("Took dinner over", "Marta J."), ("Shoveled a walk", null)], forGrace.Messages.Select(m => (m.Text, m.Name)));
        Assert.DoesNotContain("Jensen", await grace.GetStringAsync("/api/goals/acts/messages"));

        // Anyone else gets the words alone.
        var anyone = _app.CreateClient();
        var forAnyone = await anyone.GetFromJsonAsync<PublicMessages>("/api/goals/acts/messages");
        Assert.False(forAnyone!.ShowsNames);
        Assert.Equal([("Took dinner over", null), ("Shoveled a walk", (string?)null)], forAnyone.Messages.Select(m => (m.Text, m.Name)));
        Assert.DoesNotContain("Marta", await anyone.GetStringAsync("/api/goals/acts/messages"));
        var stats = await anyone.GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.Goals["acts"].Total);
    }

    [Fact]
    public async Task A_refused_message_adds_nothing()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");
        var grace = await _app.PersonIdAsync("Grace");
        Task<HttpResponseMessage> Send(int person, string goal, string? text) =>
            client.PostAsJsonAsync($"/api/people/{person}/messages/{goal}", new { text, showName = true });

        Assert.Equal(HttpStatusCode.BadRequest, (await Send(marta, "acts", " \n ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(marta, "acts", null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(marta, "acts", new string('a', 201))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(marta, "temple", "Hello")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(grace, "acts", "Hello")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await _app.CreateClient().PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "Hello" })).StatusCode);

        var household = await BingoApp.ReadHouseholdAsync(await client.GetAsync("/api/household"));
        Assert.Equal(0, household.Members.Single(m => m.Id == marta).Progress["acts"].Count);
        Assert.Empty((await client.GetFromJsonAsync<PublicMessages>("/api/goals/acts/messages"))!.Messages);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/goals/temple/messages")).StatusCode);
    }

    [Fact]
    public async Task Middle_names_are_kept_for_signing_in_but_not_shown()
    {
        var marta = await _app.PersonIdAsync("Marta");
        await using (var scope = _app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
            await db.People.Where(p => p.Id == marta).ExecuteUpdateAsync(s => s.SetProperty(p => p.FirstName, "Marta Ann"));
        }

        var found = await _app.CreateClient().GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=ann%20jensen");
        Assert.Equal("Marta Jensen", found!.Single(e => e.Kind == "person").Name);

        var client = await _app.SignedInAsAsync("Marta Ann", "0385");
        Assert.DoesNotContain("Ann", await client.GetStringAsync("/api/session"));
        var household = await BingoApp.ReadHouseholdAsync(
            await client.PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "Raked leaves", showName = true }));
        var member = household.Members.Single(m => m.Id == marta);
        Assert.Equal(("Marta", "Marta J."), (member.FirstName, member.Signature));
        Assert.Equal("Marta J.", (await client.GetFromJsonAsync<PublicMessages>("/api/goals/acts/messages"))!.Messages.Single().Name);
    }

    [Fact]
    public async Task A_search_tells_namesakes_in_a_household_apart_even_when_it_finds_only_one()
    {
        var (sam, marta) = (await _app.PersonIdAsync("Sam"), await _app.PersonIdAsync("Marta"));
        await using (var scope = _app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<BingoDb>();
            await db.People.Where(p => p.Id == sam).ExecuteUpdateAsync(s => s.SetProperty(p => p.FirstName, "John Mark"));
            await db.People.Where(p => p.Id == marta).ExecuteUpdateAsync(s => s.SetProperty(p => p.FirstName, "John Paul"));
        }

        var found = await _app.CreateClient().GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=paul%20jensen");
        Assert.Equal("John Paul Jensen", found!.Single(e => e.Kind == "person").Name);
    }

    [Theory]
    [InlineData("Marta", false, "Marta")]
    [InlineData("Marta Ann Louise", false, "Marta")]
    [InlineData("J. Reuben Alan", false, "J. Reuben")]
    [InlineData("J", false, "J")]
    [InlineData("Mary Ann", true, "Mary Ann")]
    public void A_first_name_is_shown_without_middle_names(string stored, bool addedInApp, string shown) =>
        Assert.Equal(shown, ShownName.First(stored, addedInApp));

    [Fact]
    public void People_in_a_household_who_would_look_the_same_keep_their_middle_names()
    {
        Person Someone(int id, int household, string first) =>
            new() { Id = id, HouseholdId = household, FirstName = first, LastName = "Jensen", PinHash = "" };
        var names = ShownName.FirstNames([Someone(1, 1, "John Paul"), Someone(2, 1, "John Mark"), Someone(3, 1, "Ruth Ann"), Someone(4, 2, "John Lee")]);
        Assert.Equal(["John Paul", "John Mark", "Ruth", "John"], [names[1], names[2], names[3], names[4]]);
    }

    [Fact]
    public async Task Sending_a_message_again_does_not_count_it_twice()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");
        Task<HttpResponseMessage> Send(string key) =>
            client.PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "Raked leaves", showName = false, key });

        foreach (var answer in await Task.WhenAll(Send("first"), Send("first"), Send("first"))) answer.EnsureSuccessStatusCode();
        var member = (await BingoApp.ReadHouseholdAsync(await Send("first"))).Members.Single(m => m.Id == marta);
        Assert.Single(member.Messages);
        Assert.Equal(1, member.Progress["acts"].Count);

        // The same words with a key of their own are another act.
        member = (await BingoApp.ReadHouseholdAsync(await Send("second"))).Members.Single(m => m.Id == marta);
        Assert.Equal(2, member.Messages.Length);
        Assert.Equal(2, member.Progress["acts"].Count);

        Assert.Equal(HttpStatusCode.BadRequest, (await Send(new string('x', 41))).StatusCode);
    }

    [Fact]
    public async Task Removing_a_message_keeps_the_act_and_a_count_never_drops_below_its_messages()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");
        await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = 1 });
        await client.PostAsJsonAsync($"/api/people/{marta}/messages/acts", new { text = "Raked leaves", showName = false });

        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = -5 }));
        var member = household.Members.Single(m => m.Id == marta);
        Assert.Equal(1, member.Progress["acts"].Count);
        var path = $"/api/people/{marta}/messages/{member.Messages.Single().Id}";

        var grace = await _app.SignedInAsAsync("Grace", "0590");
        Assert.Equal(HttpStatusCode.NotFound, (await grace.DeleteAsync(path)).StatusCode);

        household = await BingoApp.ReadHouseholdAsync(await client.DeleteAsync(path));
        member = household.Members.Single(m => m.Id == marta);
        Assert.Empty(member.Messages);
        Assert.Equal(1, member.Progress["acts"].Count);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync(path)).StatusCode);

        household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/acts", new { delta = -1 }));
        Assert.Equal(0, household.Members.Single(m => m.Id == marta).Progress["acts"].Count);
    }

    [Fact]
    public async Task Changing_a_pin_needs_the_current_one()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");

        var missing = await client.PutAsJsonAsync("/api/pin", new { pin = "2468" });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        var wrong = await client.PutAsJsonAsync("/api/pin", new { currentPin = "0000", pin = "2468" });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        var stillOld = await _app.CreateClient().PostAsJsonAsync("/api/session",
            new { kind = "person", id = await _app.PersonIdAsync("Marta"), pin = "0385" });
        Assert.Equal(HttpStatusCode.OK, stillOld.StatusCode);
    }

    [Fact]
    public async Task Changing_a_pin_signs_out_every_other_device()
    {
        var phone = await _app.SignedInAsAsync("Marta", "0385");
        var otherDevice = await _app.SignedInAsAsync("Marta", "0385");
        Assert.Equal(HttpStatusCode.OK, (await otherDevice.GetAsync("/api/household")).StatusCode);

        var change = await phone.PutAsJsonAsync("/api/pin", new { currentPin = "0385", pin = "2468" });
        Assert.Equal(HttpStatusCode.NoContent, change.StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await phone.GetAsync("/api/household")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await otherDevice.GetAsync("/api/household")).StatusCode);
        var takeover = await otherDevice.PutAsJsonAsync("/api/pin", new { currentPin = "2468", pin = "1357" });
        Assert.Equal(HttpStatusCode.Unauthorized, takeover.StatusCode);
    }

    [Fact]
    public async Task The_database_uses_the_rollback_journal()
    {
        Assert.Equal("delete", await _app.JournalModeAsync());
    }

    [Fact]
    public async Task Someone_added_with_their_own_last_name_is_found_by_it()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        await client.PostAsJsonAsync("/api/household/members", new { firstName = "Grace", lastName = "Okafor-Lund", pin = "0611" });

        var found = await _app.CreateClient().GetFromJsonAsync<DirectoryEntry[]>("/api/directory?q=grace%20lund");
        Assert.Equal(["Grace Okafor-Lund", "Jensen household"], found!.Select(f => f.Name));
    }

    [Fact]
    public async Task The_import_skips_a_person_with_no_last_name_and_says_so()
    {
        using var scope = _app.Services.CreateScope();
        var importer = scope.ServiceProvider.GetRequiredService<Bingo.Api.Import.CsvImporter>();
        var result = await importer.ImportAsync(BingoApp.Households, "Household,FirstName,LastName,Pin\nJensen household,Cher,,0101\n");

        Assert.Equal(0, result.PeopleAdded);
        Assert.Contains(result.Problems, p => p.Contains("last name for Cher is blank"));
    }

    [Fact]
    public async Task Changing_a_pin_replaces_the_old_one()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/api/pin", new { currentPin = "0385", pin = "12" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync("/api/pin", new { currentPin = "0385", pin = "2468" })).StatusCode);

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
    public async Task The_card_carries_the_ward_theme_for_the_free_space()
    {
        var card = await _app.CreateClient().GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.Equal("Rejoice in the Light of Christ", card!.Theme);
        Assert.Equal(GoalCatalog.FreeSpace, card.Grid[12]);
    }

    [Fact]
    public async Task Memorizing_either_scripture_finishes_the_space_and_both_are_counted()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync($"/api/people/{marta}/progress/mem", new { item = "John 8:12", done = true }));
        Assert.True(household.Members.Single(m => m.Id == marta).Progress["mem"].Done);

        await client.PutAsJsonAsync($"/api/people/{marta}/progress/mem", new { item = "Matthew 5:14-16", done = true });
        var stats = await _app.CreateClient().GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.Goals["mem"].Total);
        Assert.Equal(1, stats.Goals["mem"].HouseholdsDone);
    }

    [Fact]
    public async Task Family_home_evening_is_counted_once_for_the_household()
    {
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        await client.PutAsJsonAsync("/api/household/progress/fhe", new { delta = 1 });
        var household = await BingoApp.ReadHouseholdAsync(
            await client.PutAsJsonAsync("/api/household/progress/fhe", new { delta = 1 }));

        Assert.Equal(2, household.Shared["fhe"].Count);
        Assert.All(household.Members, m => Assert.Equal(2, m.Progress["fhe"].Count));
        Assert.Contains(household.Cells, c => c.GoalId == "fhe" && c.Done);
        Assert.Contains(household.Members[0].Cells, c => c.GoalId == "fhe" && c.Done);

        var stats = await _app.CreateClient().GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.Goals["fhe"].Total);
        Assert.Equal(1, stats.Goals["fhe"].HouseholdsDone);

        var asOnePerson = await client.PutAsJsonAsync($"/api/people/{marta}/progress/fhe", new { delta = 1 });
        Assert.Equal(HttpStatusCode.BadRequest, asOnePerson.StatusCode);
        var personalGoalAsHousehold = await client.PutAsJsonAsync("/api/household/progress/hunt", new { done = true });
        Assert.Equal(HttpStatusCode.BadRequest, personalGoalAsHousehold.StatusCode);
    }

    [Fact]
    public async Task A_space_cannot_be_marked_before_it_opens()
    {
        _app.Clock.GoTo(2027, 1, 15);
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        var card = await client.GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.Equal(GoalStatus.Upcoming, card!.Goals.Single(g => g.Id == "openhouse").Status);

        var early = await client.PutAsJsonAsync($"/api/people/{marta}/progress/openhouse", new { item = "Salt Lake Temple", done = true });
        Assert.Equal(HttpStatusCode.BadRequest, early.StatusCode);
    }

    [Fact]
    public async Task A_closing_date_includes_the_whole_last_day_in_utah()
    {
        // 05:00 UTC on October 2 is still the evening of October 1 in Utah.
        _app.Clock.Now = new DateTimeOffset(2027, 10, 2, 5, 0, 0, TimeSpan.Zero);
        var client = await _app.SignedInAsAsync("Marta", "0385");
        var marta = await _app.PersonIdAsync("Marta");

        var lastEvening = await client.PutAsJsonAsync($"/api/people/{marta}/progress/openhouse", new { item = "Salt Lake Temple", done = true });
        Assert.Equal(HttpStatusCode.OK, lastEvening.StatusCode);
    }

    [Fact]
    public async Task After_the_open_house_closes_those_who_went_keep_it_and_the_rest_get_the_replacement()
    {
        var marta = await _app.PersonIdAsync("Marta");
        var grace = await _app.PersonIdAsync("Grace");
        var june = await _app.SignedInAsAsync("Marta", "0385");
        await june.PutAsJsonAsync($"/api/people/{marta}/progress/openhouse", new { item = "Salt Lake Temple", done = true });
        var tooSoon = await june.PutAsJsonAsync($"/api/people/{marta}/progress/visitorcenter", new { done = true });
        Assert.Equal(HttpStatusCode.BadRequest, tooSoon.StatusCode);

        _app.Clock.GoTo(2027, 10, 2);

        // The Jensens went: their household card keeps the open house, and it can no longer change.
        var jensens = await _app.SignedInAsAsync("Marta", "0385");
        var jensenCard = await BingoApp.ReadHouseholdAsync(await jensens.GetAsync("/api/household"));
        var space = Array.FindIndex(jensenCard.Cells, c => c.GoalId == "openhouse");
        Assert.True(jensenCard.Cells[space].Done);
        Assert.Equal([marta], jensenCard.Cells[space].FinishedBy);
        var undo = await jensens.PutAsJsonAsync($"/api/people/{marta}/progress/openhouse", new { item = "Salt Lake Temple", done = false });
        Assert.Equal(HttpStatusCode.BadRequest, undo.StatusCode);

        // Sam did not go himself, so his own card has the replacement in that space.
        var sam = jensenCard.Members.Single(m => m.FirstName == "Sam");
        Assert.Equal("visitorcenter", sam.Cells[space].GoalId);
        Assert.False(sam.Cells[space].Done);

        // The Okafors did not go: the replacement is on their household card and can be marked.
        var okafors = await _app.SignedInAsAsync("Grace", "0590");
        var okaforCard = await BingoApp.ReadHouseholdAsync(await okafors.GetAsync("/api/household"));
        Assert.Equal("visitorcenter", okaforCard.Cells[space].GoalId);
        okaforCard = await BingoApp.ReadHouseholdAsync(
            await okafors.PutAsJsonAsync($"/api/people/{grace}/progress/visitorcenter", new { done = true }));
        Assert.True(okaforCard.Cells[space].Done);

        // The ward card shows the replacement, and both households count as having filled the space.
        var anyone = _app.CreateClient();
        var card = await anyone.GetFromJsonAsync<CardView>("/api/card", GoalCatalog.JsonOptions);
        Assert.Equal("visitorcenter", card!.Grid[space]);
        var stats = await anyone.GetFromJsonAsync<WardStats>("/api/stats", GoalCatalog.JsonOptions);
        Assert.Equal(2, stats!.CellHouseholdsDone[space]);
    }

    [Fact]
    public async Task Importing_the_same_list_again_adds_nothing()
    {
        await _app.SeedAsync();
        Assert.Equal(2, await _app.HouseholdCountAsync());
    }
}
