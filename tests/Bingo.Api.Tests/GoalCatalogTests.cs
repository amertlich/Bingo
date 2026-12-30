using Bingo.Api.Goals;

namespace Bingo.Api.Tests;

public class GoalCatalogTests
{
    private static readonly GoalDefinition Replacement = new("after", "", "", "", GoalKind.Check);

    private static string?[] GridWith(params string[] goals)
    {
        var grid = new string?[GoalCatalog.GridSize];
        for (var i = 0; i < goals.Length; i++) grid[i] = goals[i];
        return grid;
    }

    [Fact]
    public void The_shipped_card_is_valid()
    {
        var catalog = GoalCatalog.Load(Path.Combine(AppContext.BaseDirectory, "goals.json"));
        Assert.Equal(GoalCatalog.GridSize, catalog.Card.Grid.Length);
    }

    [Fact]
    public void A_replacement_needs_a_closing_date()
    {
        var dated = new GoalDefinition("event", "", "", "", GoalKind.Check, ReplacedBy: "after");
        var error = Assert.Throws<InvalidOperationException>(() =>
            new GoalCatalog(new CardDefinition(2027, GridWith("event"), [dated, Replacement])));
        Assert.Contains("closing date", error.Message);
    }

    [Fact]
    public void A_replacement_cannot_also_sit_on_the_grid()
    {
        var dated = new GoalDefinition("event", "", "", "", GoalKind.Check, Closes: new DateOnly(2027, 10, 1), ReplacedBy: "after");
        Assert.Throws<InvalidOperationException>(() =>
            new GoalCatalog(new CardDefinition(2027, GridWith("event", "after"), [dated, Replacement])));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    public void A_checklist_cannot_need_fewer_than_one_item_or_more_than_it_has(int completeAt)
    {
        var list = new GoalDefinition("list", "", "", "", GoalKind.Checklist, ["a", "b"], CompleteAt: completeAt);
        var error = Assert.Throws<InvalidOperationException>(() =>
            new GoalCatalog(new CardDefinition(2027, GridWith("list"), [list])));
        Assert.Contains("completeAt", error.Message);
    }

    [Theory]
    [InlineData(GoalKind.Check, null)]
    [InlineData(GoalKind.Counter, "household")]
    public void Only_a_counter_kept_for_each_person_can_have_messages(GoalKind kind, string? scope)
    {
        var goal = new GoalDefinition("acts", "", "", "", kind, Scope: scope, Messages: true);
        var error = Assert.Throws<InvalidOperationException>(() =>
            new GoalCatalog(new CardDefinition(2027, GridWith("acts"), [goal])));
        Assert.Contains("messages", error.Message);
    }

    [Fact]
    public void A_goal_with_no_dates_is_always_open()
    {
        Assert.Equal(GoalStatus.Open, GoalCatalog.StatusOf(Replacement, new DateOnly(2027, 1, 1)));
    }

    [Fact]
    public void Opening_and_closing_dates_are_both_inclusive()
    {
        var dated = new GoalDefinition("event", "", "", "", GoalKind.Check, Opens: new DateOnly(2027, 2, 25), Closes: new DateOnly(2027, 10, 1));
        Assert.Equal(GoalStatus.Upcoming, GoalCatalog.StatusOf(dated, new DateOnly(2027, 2, 24)));
        Assert.Equal(GoalStatus.Open, GoalCatalog.StatusOf(dated, new DateOnly(2027, 2, 25)));
        Assert.Equal(GoalStatus.Open, GoalCatalog.StatusOf(dated, new DateOnly(2027, 10, 1)));
        Assert.Equal(GoalStatus.Closed, GoalCatalog.StatusOf(dated, new DateOnly(2027, 10, 2)));
    }
}
