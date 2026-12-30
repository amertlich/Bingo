using System.Text.Json;
using System.Text.Json.Serialization;

namespace Bingo.Api.Goals;

public enum GoalKind
{
    /// <summary>A single thing that is either done or not.</summary>
    Check,
    /// <summary>A list of items a person ticks off one by one.</summary>
    Checklist,
    /// <summary>A running count, such as acts of service.</summary>
    Counter,
}

public enum GoalStatus
{
    /// <summary>Its opening date has not arrived: shown on the card, but it cannot be marked yet.</summary>
    Upcoming,
    Open,
    /// <summary>Its closing date has passed: what was marked stays, but nothing can change.</summary>
    Closed,
}

public sealed record GoalDefinition(
    string Id,
    string Label,
    string Title,
    string Description,
    GoalKind Kind,
    string[]? Items = null,
    string? CompleteWhen = null,
    int? WardTarget = null,
    string? Scope = null,
    DateOnly? Opens = null,
    DateOnly? Closes = null,
    string? ReplacedBy = null,
    string? Total = null,
    int? CompleteAt = null,
    bool Messages = false)
{
    /// <summary>
    /// How many items finish a checklist: the number it names, one if it says "any", otherwise
    /// every item. Items ticked past that number still count toward totals.
    /// </summary>
    public int ItemsNeeded => CompleteAt
        ?? (string.Equals(CompleteWhen, "any", StringComparison.OrdinalIgnoreCase) ? 1 : Items?.Length ?? 0);

    /// <summary>
    /// A household goal is something a family does together, such as a family home evening.
    /// It is logged once for the household, not once for each person in it.
    /// </summary>
    public bool ForHousehold => string.Equals(Scope, "household", StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// The card everyone plays: 25 grid cells, each a goal id, "free", or null for a space
/// that has not been decided yet. Theme, when set, is the ward's theme for the year and is what
/// the free space in the middle of the card says. Loaded once from goals.json.
/// </summary>
public sealed record CardDefinition(int Year, string?[] Grid, GoalDefinition[] Goals, string? TimeZone = null, string? Theme = null);

public sealed class GoalCatalog
{
    public const string FreeSpace = "free";
    public const int GridSize = 25;
    public const string DefaultTimeZone = "America/Denver";

    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    private readonly Dictionary<string, GoalDefinition> _byId;
    private readonly Dictionary<string, GoalDefinition> _originalOf = new(StringComparer.Ordinal);
    private readonly HashSet<string> _onGrid;
    private readonly TimeZoneInfo _zone;

    public GoalCatalog(CardDefinition card)
    {
        if (card.Grid.Length != GridSize)
            throw new InvalidOperationException($"goals.json: grid must have {GridSize} cells but has {card.Grid.Length}.");

        _byId = new Dictionary<string, GoalDefinition>(StringComparer.Ordinal);
        foreach (var goal in card.Goals)
        {
            if (goal.Id == FreeSpace)
                throw new InvalidOperationException($"goals.json: \"{FreeSpace}\" is reserved for the free space.");
            if (goal.Kind == GoalKind.Checklist && goal.Items is not { Length: > 0 })
                throw new InvalidOperationException($"goals.json: checklist goal \"{goal.Id}\" needs items.");
            if (goal.CompleteAt is { } needed && (goal.Kind != GoalKind.Checklist || needed < 1 || needed > goal.Items!.Length))
                throw new InvalidOperationException($"goals.json: goal \"{goal.Id}\" has a completeAt that is not a number of its checklist items.");
            if (goal.Messages && (goal.Kind != GoalKind.Counter || goal.ForHousehold))
                throw new InvalidOperationException($"goals.json: goal \"{goal.Id}\" has messages, which only a counter tracked for each person can have.");
            if (goal.Opens > goal.Closes)
                throw new InvalidOperationException($"goals.json: goal \"{goal.Id}\" closes before it opens.");
            if (!_byId.TryAdd(goal.Id, goal))
                throw new InvalidOperationException($"goals.json: goal id \"{goal.Id}\" is used twice.");
        }

        foreach (var cell in card.Grid)
        {
            if (cell is not null && cell != FreeSpace && !_byId.ContainsKey(cell))
                throw new InvalidOperationException($"goals.json: grid uses unknown goal \"{cell}\".");
        }
        _onGrid = card.Grid.Where(c => c is not null && c != FreeSpace).Select(c => c!).ToHashSet(StringComparer.Ordinal);
        if (_onGrid.Count != card.Grid.Count(c => c is not null && c != FreeSpace))
            throw new InvalidOperationException("goals.json: a goal appears on the grid more than once.");

        foreach (var goal in card.Goals.Where(g => g.ReplacedBy is not null))
        {
            if (goal.Closes is null)
                throw new InvalidOperationException($"goals.json: goal \"{goal.Id}\" has a replacement but no closing date.");
            if (!_byId.TryGetValue(goal.ReplacedBy!, out var replacement))
                throw new InvalidOperationException($"goals.json: goal \"{goal.Id}\" is replaced by unknown goal \"{goal.ReplacedBy}\".");
            if (_onGrid.Contains(replacement.Id) || replacement.ReplacedBy is not null || replacement.ForHousehold != goal.ForHousehold)
                throw new InvalidOperationException($"goals.json: \"{replacement.Id}\" cannot replace \"{goal.Id}\". A replacement is off the grid, is not itself replaced, and is tracked the same way.");
            if (!_originalOf.TryAdd(replacement.Id, goal))
                throw new InvalidOperationException($"goals.json: \"{replacement.Id}\" replaces more than one goal.");
        }

        try
        {
            _zone = TimeZoneInfo.FindSystemTimeZoneById(card.TimeZone ?? DefaultTimeZone);
        }
        catch (TimeZoneNotFoundException)
        {
            throw new InvalidOperationException($"goals.json: unknown time zone \"{card.TimeZone}\".");
        }

        Card = card;
    }

    public CardDefinition Card { get; }

    public GoalDefinition? Find(string id) => _byId.GetValueOrDefault(id);

    /// <summary>Today's date where the ward is. Opening and closing dates are whole local days.</summary>
    public DateOnly Today(TimeProvider clock) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(clock.GetUtcNow(), _zone).DateTime);

    /// <summary>Both dates are inclusive: a goal that closes on October 1 can still be marked that day.</summary>
    public static GoalStatus StatusOf(GoalDefinition goal, DateOnly today) =>
        goal.Opens > today ? GoalStatus.Upcoming
        : goal.Closes < today ? GoalStatus.Closed
        : GoalStatus.Open;

    /// <summary>
    /// The goal a grid cell shows. Once a goal with a replacement has closed, a card that finished
    /// it keeps it; a card that did not gets the replacement, so nobody is left with a dead space.
    /// </summary>
    public GoalDefinition Effective(GoalDefinition goal, bool finished, DateOnly today) =>
        goal.ReplacedBy is { } replacement && !finished && StatusOf(goal, today) == GoalStatus.Closed
            ? _byId[replacement]
            : goal;

    /// <summary>
    /// Whether progress on a goal can change today. A replacement only comes into play once the
    /// goal it stands in for has closed.
    /// </summary>
    public bool CanChange(GoalDefinition goal, DateOnly today)
    {
        if (StatusOf(goal, today) != GoalStatus.Open) return false;
        if (_onGrid.Contains(goal.Id)) return true;
        return _originalOf.TryGetValue(goal.Id, out var original) && StatusOf(original, today) == GoalStatus.Closed;
    }

    public static GoalCatalog Load(string path)
    {
        using var stream = File.OpenRead(path);
        var card = JsonSerializer.Deserialize<CardDefinition>(stream, JsonOptions)
            ?? throw new InvalidOperationException($"{path} is empty.");
        return new GoalCatalog(card);
    }
}
