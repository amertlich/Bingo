using Bingo.Api.Auth;
using Bingo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Goals;

/// <summary>
/// One of the 25 cells as a particular card shows it. GoalId is "free", null for a space not yet
/// decided, or the goal in play there, which is the replacement when the original closed unfinished.
/// </summary>
public sealed record CellView(string? GoalId, bool Done, int[] FinishedBy);

/// <summary>Signature is how a message is signed when the writer includes their name: "Marta J."</summary>
public sealed record MemberView(
    int Id,
    string FirstName,
    string LastName,
    string Signature,
    Dictionary<string, GoalProgress> Progress,
    CellView[] Cells,
    int DoneCount,
    int[][] BingoLines,
    MessageView[] Messages);

/// <summary>A message as its own household sees it, whether or not the ward sees the name.</summary>
public sealed record MessageView(int Id, string GoalId, string Text, bool ShowName);

/// <summary>A message as the ward sees it. Name is null for an anonymous one, and always when names are not shown.</summary>
public sealed record PublicMessage(int Id, string Text, string? Name);

/// <summary>ShowsNames is true for someone signed in, so the page knows a missing name means anonymous.</summary>
public sealed record PublicMessages(bool ShowsNames, PublicMessage[] Messages);

/// <summary>
/// A household's card. A space is filled for the household as soon as one member finishes it;
/// FinishedBy lists who, so the card can show their initials. Shared holds the goals the household
/// does together, which have one tally for everyone.
/// </summary>
public sealed record HouseholdView(
    int Id,
    string Name,
    MemberView[] Members,
    Dictionary<string, int[]> FinishedBy,
    Dictionary<string, GoalProgress> Shared,
    CellView[] Cells,
    int DoneCount,
    int[][] BingoLines);

public sealed record GoalStats(int HouseholdsDone, int PeopleDone, int Total, Dictionary<string, int>? Items);

/// <summary>
/// Ward totals, with no names. Completion figures count a household once however many of its
/// members finished; counts and totals (books read, acts of service) are per person, except for
/// goals a household does together, which are counted once per household.
/// </summary>
public sealed record WardStats(
    int HouseholdsTakingPart,
    int SpacesFinished,
    int Bingos,
    int[] CellHouseholdsDone,
    Dictionary<string, GoalStats> Goals);

/// <summary>The card as it stands today, for anyone: each goal with whether it can be marked yet.</summary>
public sealed record GoalView(
    string Id, string Label, string Title, string Description, GoalKind Kind, string[]? Items, string? CompleteWhen,
    int? WardTarget, string? Scope, DateOnly? Opens, DateOnly? Closes, string? ReplacedBy, string? Total, GoalStatus Status,
    int? CompleteAt = null, bool Messages = false);

public sealed record CardView(int Year, string? Theme, string?[] Grid, GoalView[] Goals, bool CanCreateHouseholds = false);

public sealed class CardService(BingoDb db, GoalCatalog catalog, TimeProvider clock, HouseholdCreation creation)
{
    /// <summary>The card with nobody's progress applied, so a closed goal shows its replacement.</summary>
    public CardView GetCard()
    {
        var today = catalog.Today(clock);
        var card = catalog.Card;
        var grid = card.Grid.Select(id => id is null or GoalCatalog.FreeSpace ? id : catalog.Effective(catalog.Find(id)!, false, today).Id).ToArray();
        var goals = card.Goals.Select(g => new GoalView(g.Id, g.Label, g.Title, g.Description, g.Kind, g.Items, g.CompleteWhen,
            g.WardTarget, g.Scope, g.Opens, g.Closes, g.ReplacedBy, g.Total, GoalCatalog.StatusOf(g, today), g.CompleteAt, g.Messages)).ToArray();
        return new CardView(card.Year, card.Theme, grid, goals, creation.Enabled);
    }

    public async Task<HouseholdView?> GetHouseholdAsync(int householdId, CancellationToken ct = default)
    {
        var household = await Households()
            .Include(h => h.People).ThenInclude(p => p.Messages)
            .FirstOrDefaultAsync(h => h.Id == householdId, ct);
        return household is null ? null : Build(household, catalog.Today(clock));
    }

    public const int MaxPublicMessages = 1000;

    /// <summary>
    /// What people wrote about a goal, newest first. Anyone can read the words. Names are only for
    /// people who are signed in, and only when the writer chose to show theirs; for anyone else the
    /// answer does not even say which messages have one. A name is a first name and an initial:
    /// full names are what the sign-in search takes, and the site never hands those out.
    /// </summary>
    public async Task<PublicMessages> GetMessagesAsync(string goalId, bool withNames, CancellationToken ct = default)
    {
        var rows = await db.Messages.AsNoTracking()
            .Where(m => m.GoalId == goalId)
            .OrderByDescending(m => m.Id)
            .Take(MaxPublicMessages)
            .Select(m => new { m.Id, m.Text, m.ShowName, m.Person.FirstName, m.Person.LastName, m.Person.AddedInApp })
            .ToListAsync(ct);
        return new PublicMessages(withNames, rows
            .Select(m => new PublicMessage(m.Id, m.Text, withNames && m.ShowName ? ShownName.Signature(m.FirstName, m.LastName, m.AddedInApp) : null))
            .ToArray());
    }

    public async Task<WardStats> GetWardStatsAsync(CancellationToken ct = default)
    {
        var households = await Households().ToListAsync(ct);
        var today = catalog.Today(clock);

        var card = catalog.Card;
        var householdsDone = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var peopleDone = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var totals = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var items = card.Goals.Where(g => g.Kind == GoalKind.Checklist)
            .ToDictionary(g => g.Id, g => g.Items!.ToDictionary(i => i, _ => 0));
        var cellsDone = new int[GoalCatalog.GridSize];

        int takingPart = 0, spaces = 0, bingos = 0;
        foreach (var household in households)
        {
            var view = Build(household, today);
            if (household.Progress.Any(r => r.Count > 0) || household.People.Any(p => p.Progress.Any(r => r.Count > 0))) takingPart++;
            spaces += view.DoneCount;
            bingos += view.BingoLines.Length;
            for (var i = 0; i < view.Cells.Length; i++)
                if (view.Cells[i].Done && view.Cells[i].GoalId != GoalCatalog.FreeSpace) cellsDone[i]++;

            foreach (var goal in card.Goals)
            {
                // A goal the household does together has one tally, so it is added once here,
                // not once for each member.
                var tallies = goal.ForHousehold ? [view.Shared[goal.Id]] : view.Members.Select(m => m.Progress[goal.Id]).ToArray();
                if (tallies.Any(t => t.Done)) householdsDone[goal.Id]++;
                foreach (var tally in tallies)
                {
                    if (tally.Done && !goal.ForHousehold) peopleDone[goal.Id]++;
                    totals[goal.Id] += tally.Count;
                    foreach (var item in tally.Items) items[goal.Id][item]++;
                }
            }
        }

        var goals = card.Goals.ToDictionary(
            g => g.Id,
            g => new GoalStats(householdsDone[g.Id], peopleDone[g.Id], totals[g.Id], items.GetValueOrDefault(g.Id)));
        return new WardStats(takingPart, spaces, bingos, cellsDone, goals);
    }

    private IQueryable<Household> Households() => db.Households.AsNoTracking()
        .Include(h => h.Progress)
        .Include(h => h.People).ThenInclude(p => p.Progress)
        .AsSplitQuery();

    private HouseholdView Build(Household household, DateOnly today)
    {
        var card = catalog.Card;
        var personal = card.Goals.Where(g => !g.ForHousehold).ToArray();
        var shared = Scoring.EvaluateAll(card.Goals.Where(g => g.ForHousehold), household.Progress);

        var firstNames = ShownName.FirstNames(household.People);
        var members = household.People
            .OrderBy(p => p.Id)
            .Select(p =>
            {
                // A shared goal shows the household's tally on every member's card.
                var progress = Scoring.EvaluateAll(personal, p.Progress);
                foreach (var (goalId, tally) in shared) progress[goalId] = tally;
                var cells = Cells(today, id => progress[id].Done, _ => []);
                return new MemberView(p.Id, firstNames[p.Id], p.LastName, ShownName.Signature(p.FirstName, p.LastName, p.AddedInApp), progress, cells,
                    cells.Count(Counts), Scoring.BingoLines(cells.Select(c => c.Done).ToArray()),
                    p.Messages.OrderByDescending(m => m.Id).Select(m => new MessageView(m.Id, m.GoalId, m.Text, m.ShowName)).ToArray());
            })
            .ToArray();

        var finishedBy = card.Goals.ToDictionary(
            g => g.Id,
            g => g.ForHousehold ? [] : members.Where(m => m.Progress[g.Id].Done).Select(m => m.Id).ToArray());
        bool Done(string id) => shared.TryGetValue(id, out var tally) ? tally.Done : finishedBy[id].Length > 0;

        var householdCells = Cells(today, Done, id => finishedBy[id]);
        return new HouseholdView(household.Id, household.Name, members, finishedBy, shared, householdCells,
            householdCells.Count(Counts), Scoring.BingoLines(householdCells.Select(c => c.Done).ToArray()));
    }

    private static bool Counts(CellView cell) => cell.Done && cell.GoalId != GoalCatalog.FreeSpace;

    /// <summary>Works out what each grid cell shows for one card, given which goals that card has finished.</summary>
    private CellView[] Cells(DateOnly today, Func<string, bool> done, Func<string, int[]> finishedBy) =>
        catalog.Card.Grid.Select(id =>
        {
            if (id is null) return new CellView(null, false, []);
            if (id == GoalCatalog.FreeSpace) return new CellView(id, true, []);

            var goal = catalog.Effective(catalog.Find(id)!, done(id), today);
            var open = GoalCatalog.StatusOf(goal, today) != GoalStatus.Upcoming;
            return new CellView(goal.Id, open && done(goal.Id), finishedBy(goal.Id));
        }).ToArray();
}
