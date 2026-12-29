using Bingo.Api.Data;
using Bingo.Api.Goals;
using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Endpoints;

public sealed record DirectoryEntry(string Kind, int Id, string Name);

/// <summary>What anyone can see without signing in: the card, anonymous ward totals, and the name search.</summary>
public static class PublicEndpoints
{
    public const int MinSearchLength = 2;
    public const int MaxSearchResults = 12;

    public static void MapPublicEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/card", (CardService cards) => cards.GetCard());

        api.MapGet("/stats", (CardService cards, CancellationToken ct) => cards.GetWardStatsAsync(ct));

        // Names only appear once someone has typed part of one, so the page never lists the whole ward.
        api.MapGet("/directory", async (string? q, BingoDb db, CancellationToken ct) =>
        {
            var term = (q ?? "").Trim();
            if (term.Length < MinSearchLength) return Results.Ok(Array.Empty<DirectoryEntry>());

            var pattern = "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";

            var households = await db.Households.AsNoTracking()
                .Where(h => EF.Functions.Like(h.Name, pattern, "\\"))
                .OrderBy(h => h.Name).Take(MaxSearchResults)
                .Select(h => new DirectoryEntry("household", h.Id, h.Name))
                .ToListAsync(ct);

            var people = await db.People.AsNoTracking()
                .Where(p => EF.Functions.Like(p.LastName + ", " + p.FirstName, pattern, "\\")
                         || EF.Functions.Like(p.FirstName + " " + p.LastName, pattern, "\\"))
                .OrderBy(p => p.LastName).ThenBy(p => p.FirstName).Take(MaxSearchResults)
                .Select(p => new DirectoryEntry("person", p.Id, p.LastName + ", " + p.FirstName))
                .ToListAsync(ct);

            return Results.Ok(households.Concat(people).OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase).Take(MaxSearchResults));
        }).RequireRateLimiting(RateLimits.Search);
    }
}

/// <summary>
/// Limits per address. They are separate because a whole congregation can sit behind one address
/// (the meetinghouse Wi-Fi): searching fires a request for most keystrokes, signing in fires one.
/// </summary>
public static class RateLimits
{
    public const string Search = "search";
    public const string SignIn = "signin";
}
