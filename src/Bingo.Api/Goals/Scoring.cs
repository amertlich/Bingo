using Bingo.Api.Data;

namespace Bingo.Api.Goals;

/// <summary>One person's standing on one goal.</summary>
public sealed record GoalProgress(bool Done, int Count, string[] Items)
{
    public static readonly GoalProgress None = new(false, 0, []);
}

/// <summary>
/// The rules for what counts as done. Everything else (household cards, ward totals)
/// is derived from these, so the stored rows stay plain facts about one person.
/// </summary>
public static class Scoring
{
    /// <summary>Rows, columns and both diagonals of the 5x5 grid, as cell indexes.</summary>
    public static readonly int[][] Lines = BuildLines();

    public static GoalProgress Evaluate(GoalDefinition goal, IEnumerable<Progress> rowsForGoal)
    {
        switch (goal.Kind)
        {
            case GoalKind.Checklist:
            {
                var ticked = rowsForGoal.Where(r => r.Count > 0).Select(r => r.ItemKey).ToHashSet(StringComparer.Ordinal);
                var items = goal.Items!.Where(ticked.Contains).ToArray();
                var done = goal.AnyItemCompletes ? items.Length > 0 : items.Length == goal.Items!.Length;
                return new GoalProgress(done, items.Length, items);
            }
            case GoalKind.Counter:
            {
                var count = rowsForGoal.Sum(r => r.Count);
                return new GoalProgress(count > 0, count, []);
            }
            default:
            {
                var done = rowsForGoal.Any(r => r.Count > 0);
                return new GoalProgress(done, done ? 1 : 0, []);
            }
        }
    }

    public static Dictionary<string, GoalProgress> EvaluateAll(CardDefinition card, IEnumerable<Progress> rowsForPerson)
    {
        var byGoal = rowsForPerson.ToLookup(r => r.GoalId, StringComparer.Ordinal);
        return card.Goals.ToDictionary(g => g.Id, g => Evaluate(g, byGoal[g.Id]), StringComparer.Ordinal);
    }

    /// <summary>The lines that are complete. The free space always counts; an undecided space never does.</summary>
    public static int[][] BingoLines(string?[] grid, Func<string, bool> goalDone)
    {
        var filled = grid.Select(cell => cell switch
        {
            null => false,
            GoalCatalog.FreeSpace => true,
            _ => goalDone(cell),
        }).ToArray();
        return Lines.Where(line => line.All(i => filled[i])).ToArray();
    }

    private static int[][] BuildLines()
    {
        var lines = new List<int[]>();
        for (var i = 0; i < 5; i++)
        {
            lines.Add(Enumerable.Range(0, 5).Select(j => i * 5 + j).ToArray());
            lines.Add(Enumerable.Range(0, 5).Select(j => j * 5 + i).ToArray());
        }
        lines.Add([0, 6, 12, 18, 24]);
        lines.Add([4, 8, 12, 16, 20]);
        return lines.ToArray();
    }
}
