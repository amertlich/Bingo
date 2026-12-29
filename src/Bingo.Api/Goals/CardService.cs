using Bingo.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Goals;

public sealed record MemberView(
    int Id,
    string FirstName,
    string LastName,
    Dictionary<string, GoalProgress> Progress,
    int DoneCount,
    int[][] BingoLines);

/// <summary>
/// A household's card. A space is filled for the household as soon as one member finishes it;
/// FinishedBy lists who, so the card can show their initials.
/// </summary>
public sealed record HouseholdView(
    int Id,
    string Name,
    MemberView[] Members,
    Dictionary<string, int[]> FinishedBy,
    int DoneCount,
    int[][] BingoLines);

public sealed record GoalStats(int HouseholdsDone, int PeopleDone, int Total, Dictionary<string, int>? Items);

/// <summary>
/// Ward totals, with no names. Completion figures count a household once however many of its
/// members finished; counts and totals (books read, acts of service) are per person.
/// </summary>
public sealed record WardStats(
    int TotalHouseholds,
    int HouseholdsTakingPart,
    int SpacesFinished,
    int Bingos,
    Dictionary<string, GoalStats> Goals);

public sealed class CardService(BingoDb db, GoalCatalog catalog)
{
    public async Task<HouseholdView?> GetHouseholdAsync(int householdId, CancellationToken ct = default)
    {
        var household = await db.Households.AsNoTracking()
            .Include(h => h.People).ThenInclude(p => p.Progress)
            .AsSplitQuery()
            .FirstOrDefaultAsync(h => h.Id == householdId, ct);
        return household is null ? null : Build(household);
    }

    public async Task<WardStats> GetWardStatsAsync(CancellationToken ct = default)
    {
        var households = await db.Households.AsNoTracking()
            .Include(h => h.People).ThenInclude(p => p.Progress)
            .AsSplitQuery()
            .ToListAsync(ct);

        var card = catalog.Card;
        var householdsDone = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var peopleDone = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var totals = card.Goals.ToDictionary(g => g.Id, _ => 0);
        var items = card.Goals.Where(g => g.Kind == GoalKind.Checklist)
            .ToDictionary(g => g.Id, g => g.Items!.ToDictionary(i => i, _ => 0));

        int takingPart = 0, spaces = 0, bingos = 0;
        foreach (var household in households)
        {
            var view = Build(household);
            if (household.People.Any(p => p.Progress.Any(r => r.Count > 0))) takingPart++;
            spaces += view.DoneCount;
            bingos += view.BingoLines.Length;

            foreach (var goal in card.Goals)
            {
                if (view.FinishedBy[goal.Id].Length > 0) householdsDone[goal.Id]++;
                foreach (var member in view.Members)
                {
                    var progress = member.Progress[goal.Id];
                    if (progress.Done) peopleDone[goal.Id]++;
                    totals[goal.Id] += progress.Count;
                    foreach (var item in progress.Items) items[goal.Id][item]++;
                }
            }
        }

        var goals = card.Goals.ToDictionary(
            g => g.Id,
            g => new GoalStats(householdsDone[g.Id], peopleDone[g.Id], totals[g.Id], items.GetValueOrDefault(g.Id)));
        return new WardStats(households.Count, takingPart, spaces, bingos, goals);
    }

    private HouseholdView Build(Household household)
    {
        var card = catalog.Card;
        var members = household.People
            .OrderBy(p => p.Id)
            .Select(p =>
            {
                var progress = Scoring.EvaluateAll(card, p.Progress);
                var lines = Scoring.BingoLines(card.Grid, id => progress[id].Done);
                return new MemberView(p.Id, p.FirstName, p.LastName, progress, progress.Values.Count(g => g.Done), lines);
            })
            .ToArray();

        var finishedBy = card.Goals.ToDictionary(
            g => g.Id,
            g => members.Where(m => m.Progress[g.Id].Done).Select(m => m.Id).ToArray());
        var householdLines = Scoring.BingoLines(card.Grid, id => finishedBy[id].Length > 0);

        return new HouseholdView(household.Id, household.Name, members, finishedBy,
            finishedBy.Values.Count(ids => ids.Length > 0), householdLines);
    }
}
