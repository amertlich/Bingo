using Bingo.Api.Data;
using Bingo.Api.Goals;

namespace Bingo.Api.Tests;

public class ScoringTests
{
    private static readonly GoalDefinition AllOf = new("bom", "", "", "", GoalKind.Checklist, ["a", "b", "c"], "all");
    private static readonly GoalDefinition AnyOf = new("gospel", "", "", "", GoalKind.Checklist, ["a", "b"], "any");
    private static readonly GoalDefinition TwoOf = new("bom", "", "", "", GoalKind.Checklist, ["a", "b", "c"], CompleteAt: 2);
    private static readonly GoalDefinition Counter = new("acts", "", "", "", GoalKind.Counter);

    private static Progress Row(string goal, string item = "", int count = 1) => new() { GoalId = goal, ItemKey = item, Count = count };

    [Fact]
    public void Checklist_needs_every_item_by_default()
    {
        Assert.False(Scoring.Evaluate(AllOf, [Row("bom", "a"), Row("bom", "b")]).Done);
        var all = Scoring.Evaluate(AllOf, [Row("bom", "a"), Row("bom", "b"), Row("bom", "c")]);
        Assert.True(all.Done);
        Assert.Equal(3, all.Count);
    }

    [Fact]
    public void Checklist_marked_any_is_done_after_one_item_and_still_counts_the_rest()
    {
        Assert.False(Scoring.Evaluate(AnyOf, []).Done);
        var two = Scoring.Evaluate(AnyOf, [Row("gospel", "a"), Row("gospel", "b")]);
        Assert.True(two.Done);
        Assert.Equal(["a", "b"], two.Items);
    }

    [Fact]
    public void Checklist_with_a_number_is_done_at_that_many_items_and_still_counts_the_rest()
    {
        Assert.False(Scoring.Evaluate(TwoOf, [Row("bom", "a")]).Done);
        Assert.True(Scoring.Evaluate(TwoOf, [Row("bom", "a"), Row("bom", "c")]).Done);
        var all = Scoring.Evaluate(TwoOf, [Row("bom", "a"), Row("bom", "b"), Row("bom", "c")]);
        Assert.True(all.Done);
        Assert.Equal(3, all.Count);
    }

    [Fact]
    public void Checklist_ignores_items_that_are_no_longer_on_the_list()
    {
        Assert.Equal(0, Scoring.Evaluate(AnyOf, [Row("gospel", "removed")]).Count);
    }

    [Fact]
    public void Counter_is_done_after_the_first_one()
    {
        Assert.False(Scoring.Evaluate(Counter, []).Done);
        var seven = Scoring.Evaluate(Counter, [Row("acts", count: 7)]);
        Assert.True(seven.Done);
        Assert.Equal(7, seven.Count);
    }

    [Fact]
    public void A_line_through_the_free_space_is_a_bingo_but_an_undecided_space_blocks_one()
    {
        var grid = new string?[25];
        foreach (var i in new[] { 0, 6, 18, 24 }) grid[i] = "g" + i;
        grid[12] = GoalCatalog.FreeSpace;

        Assert.Empty(Scoring.BingoLines(grid, id => id != "g24"));
        var lines = Scoring.BingoLines(grid, _ => true);
        Assert.Equal([0, 6, 12, 18, 24], Assert.Single(lines));
    }
}
