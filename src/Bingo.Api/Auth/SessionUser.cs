using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace Bingo.Api.Auth;

/// <summary>
/// Who is signed in. A person PIN opens that person's card and their household's card;
/// a household PIN opens the household card only. PinVersion is the version of the PIN they
/// signed in with: when the PIN changes, cookies carrying an older version stop working.
/// </summary>
public sealed record SessionUser(string Kind, int HouseholdId, int? PersonId, int PinVersion)
{
    public const string PersonKind = "person";
    public const string HouseholdKind = "household";

    public ClaimsPrincipal ToPrincipal()
    {
        var claims = new List<Claim> { new("kind", Kind), new("hid", HouseholdId.ToString()), new("pv", PinVersion.ToString()) };
        if (PersonId is { } pid) claims.Add(new Claim("pid", pid.ToString()));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
    }

    public static SessionUser? From(ClaimsPrincipal? principal)
    {
        if (principal?.Identity?.IsAuthenticated != true) return null;
        var kind = principal.FindFirstValue("kind");
        if (kind is not (PersonKind or HouseholdKind)) return null;
        if (!int.TryParse(principal.FindFirstValue("hid"), out var hid)) return null;
        if (!int.TryParse(principal.FindFirstValue("pv"), out var version)) return null;
        int? pid = int.TryParse(principal.FindFirstValue("pid"), out var p) ? p : null;
        if (kind == PersonKind && pid is null) return null;
        return new SessionUser(kind, hid, pid, version);
    }
}
