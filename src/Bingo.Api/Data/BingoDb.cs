using Microsoft.EntityFrameworkCore;

namespace Bingo.Api.Data;

/// <summary>The columns sign-in needs, shared by people and households.</summary>
public interface IPinHolder
{
    int Id { get; }
    string PinHash { get; }
    /// <summary>Goes up each time the PIN changes; sessions opened with an older PIN are refused.</summary>
    int PinVersion { get; }
    int FailedPinAttempts { get; }
    DateTime? LockedUntilUtc { get; }
}

public class Household : IPinHolder
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string PinHash { get; set; }
    public int PinVersion { get; set; }
    public int FailedPinAttempts { get; set; }
    public DateTime? LockedUntilUtc { get; set; }
    /// <summary>
    /// True when someone set this household up from the sign-in page. The ward list import never
    /// adds to such a household, even one with the same name: it belongs to whoever made it.
    /// </summary>
    public bool CreatedInApp { get; set; }
    public List<Person> People { get; set; } = [];
    public List<HouseholdProgress> Progress { get; set; } = [];
}

public class Person : IPinHolder
{
    public int Id { get; set; }
    public int HouseholdId { get; set; }
    public Household Household { get; set; } = null!;
    public required string FirstName { get; set; }
    public required string LastName { get; set; }
    public required string PinHash { get; set; }
    public int PinVersion { get; set; }
    public int FailedPinAttempts { get; set; }
    public DateTime? LockedUntilUtc { get; set; }
    /// <summary>True when a household added this person themselves rather than the ward list.</summary>
    public bool AddedInApp { get; set; }
    public DateTime CreatedUtc { get; set; }
    public List<Progress> Progress { get; set; } = [];
    public List<GoalMessage> Messages { get; set; } = [];
}

/// <summary>What scoring reads from a stored row, whoever the row belongs to.</summary>
public interface IProgressFact
{
    string GoalId { get; }
    string ItemKey { get; }
    int Count { get; }
}

/// <summary>
/// One fact about one person: a goal ticked, a checklist item ticked, or a running count.
/// ItemKey is "" except for checklist items. Households and ward totals are computed from these.
/// </summary>
public class Progress : IProgressFact
{
    public int Id { get; set; }
    public int PersonId { get; set; }
    public Person Person { get; set; } = null!;
    public required string GoalId { get; set; }
    public string ItemKey { get; set; } = "";
    public int Count { get; set; }
    public DateTime UpdatedUtc { get; set; }
}

/// <summary>
/// The same kind of fact for a goal the household does together (a family home evening),
/// kept once for the household so it is not counted once per member.
/// </summary>
public class HouseholdProgress : IProgressFact
{
    public int Id { get; set; }
    public int HouseholdId { get; set; }
    public Household Household { get; set; } = null!;
    public required string GoalId { get; set; }
    public string ItemKey { get; set; } = "";
    public int Count { get; set; }
    public DateTime UpdatedUtc { get; set; }
}

/// <summary>
/// What someone wrote about one thing they added to a counter, such as an act of service. The ward
/// can read the text. It sees who wrote it only when ShowName is set.
/// </summary>
public class GoalMessage
{
    public const int MaxLength = 200;
    public const int MaxKeyLength = 40;

    public int Id { get; set; }
    public int PersonId { get; set; }
    public Person Person { get; set; } = null!;
    public required string GoalId { get; set; }
    public required string Text { get; set; }
    public bool ShowName { get; set; }
    public DateTime CreatedUtc { get; set; }
    /// <summary>Made up by the page for each message it sends, so sending one again is not a second message.</summary>
    public string? SendKey { get; set; }
}

public class BingoDb(DbContextOptions<BingoDb> options) : DbContext(options)
{
    public DbSet<Household> Households => Set<Household>();
    public DbSet<Person> People => Set<Person>();
    public DbSet<Progress> Progress => Set<Progress>();
    public DbSet<HouseholdProgress> HouseholdProgress => Set<HouseholdProgress>();
    public DbSet<GoalMessage> Messages => Set<GoalMessage>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Household>(e =>
        {
            e.Property(h => h.Name).HasMaxLength(100).UseCollation("NOCASE");
            e.HasIndex(h => h.Name).IsUnique();
        });

        model.Entity<Person>(e =>
        {
            e.Property(p => p.FirstName).HasMaxLength(50).UseCollation("NOCASE");
            e.Property(p => p.LastName).HasMaxLength(50).UseCollation("NOCASE");
            e.HasIndex(p => new { p.LastName, p.FirstName });
            e.HasOne(p => p.Household).WithMany(h => h.People).HasForeignKey(p => p.HouseholdId).OnDelete(DeleteBehavior.Cascade);
        });

        model.Entity<Progress>(e =>
        {
            e.Property(p => p.GoalId).HasMaxLength(40);
            e.Property(p => p.ItemKey).HasMaxLength(60);
            e.HasIndex(p => new { p.PersonId, p.GoalId, p.ItemKey }).IsUnique();
            e.HasOne(p => p.Person).WithMany(x => x.Progress).HasForeignKey(p => p.PersonId).OnDelete(DeleteBehavior.Cascade);
        });

        model.Entity<GoalMessage>(e =>
        {
            e.ToTable("Messages");
            e.Property(m => m.GoalId).HasMaxLength(40);
            e.Property(m => m.Text).HasMaxLength(GoalMessage.MaxLength);
            e.Property(m => m.SendKey).HasMaxLength(GoalMessage.MaxKeyLength);
            e.HasIndex(m => m.GoalId);
            e.HasIndex(m => new { m.PersonId, m.SendKey }).IsUnique();
            e.HasOne(m => m.Person).WithMany(p => p.Messages).HasForeignKey(m => m.PersonId).OnDelete(DeleteBehavior.Cascade);
        });

        model.Entity<HouseholdProgress>(e =>
        {
            e.ToTable("HouseholdProgress");
            e.Property(p => p.GoalId).HasMaxLength(40);
            e.Property(p => p.ItemKey).HasMaxLength(60);
            e.HasIndex(p => new { p.HouseholdId, p.GoalId, p.ItemKey }).IsUnique();
            e.HasOne(p => p.Household).WithMany(h => h.Progress).HasForeignKey(p => p.HouseholdId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
