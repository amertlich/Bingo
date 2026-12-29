using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace Bingo.Api.Auth;

/// <summary>
/// Who is signed in. A person PIN opens that person's card and their household's card;
/// a household PIN opens the household card only.
/// </summary>
public sealed record SessionUser(string Kind, int HouseholdId, int? PersonId)
{
    public const string PersonKind = "person";
    public const string HouseholdKind = "household";

    public ClaimsPrincipal ToPrincipal()
    {
        var claims = new List<Claim> { new("kind", Kind), new("hid", HouseholdId.ToString()) };
        if (PersonId is { } pid) claims.Add(new Claim("pid", pid.ToString()));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
    }

    public static SessionUser? From(ClaimsPrincipal principal)
    {
        if (principal.Identity?.IsAuthenticated != true) return null;
        var kind = principal.FindFirstValue("kind");
        if (kind is not (PersonKind or HouseholdKind)) return null;
        if (!int.TryParse(principal.FindFirstValue("hid"), out var hid)) return null;
        int? pid = int.TryParse(principal.FindFirstValue("pid"), out var p) ? p : null;
        if (kind == PersonKind && pid is null) return null;
        return new SessionUser(kind, hid, pid);
    }
}
