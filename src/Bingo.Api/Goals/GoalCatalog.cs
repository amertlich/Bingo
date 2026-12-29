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

public sealed record GoalDefinition(
    string Id,
    string Label,
    string Title,
    string Description,
    GoalKind Kind,
    string[]? Items = null,
    string? CompleteWhen = null,
    int? WardTarget = null)
{
    /// <summary>A checklist is finished by every item unless it says "any".</summary>
    public bool AnyItemCompletes => string.Equals(CompleteWhen, "any", StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// The card everyone plays: 25 grid cells, each a goal id, "free", or null for a space
/// that has not been decided yet. Loaded once from goals.json.
/// </summary>
public sealed record CardDefinition(int Year, string?[] Grid, GoalDefinition[] Goals);

public sealed class GoalCatalog
{
    public const string FreeSpace = "free";
    public const int GridSize = 25;

    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    private readonly Dictionary<string, GoalDefinition> _byId;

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
            if (!_byId.TryAdd(goal.Id, goal))
                throw new InvalidOperationException($"goals.json: goal id \"{goal.Id}\" is used twice.");
        }

        foreach (var cell in card.Grid)
        {
            if (cell is not null && cell != FreeSpace && !_byId.ContainsKey(cell))
                throw new InvalidOperationException($"goals.json: grid uses unknown goal \"{cell}\".");
        }

        Card = card;
    }

    public CardDefinition Card { get; }

    public GoalDefinition? Find(string id) => _byId.GetValueOrDefault(id);

    public static GoalCatalog Load(string path)
    {
        using var stream = File.OpenRead(path);
        var card = JsonSerializer.Deserialize<CardDefinition>(stream, JsonOptions)
            ?? throw new InvalidOperationException($"{path} is empty.");
        return new GoalCatalog(card);
    }
}
