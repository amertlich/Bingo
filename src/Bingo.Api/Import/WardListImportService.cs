using Bingo.Api.Data;

namespace Bingo.Api.Import;

public sealed record WardListImportSettings(string Directory);

/// <summary>
/// Imports the ward list from the import folder once the app is running.
///
/// It must not run during startup. App Service gives a container a few minutes to start answering,
/// and hashing a ward's worth of PINs can take longer than that on a small server: the container
/// was stopped for being slow, started again, and began the same import from the top. Here the
/// site comes up first and the list fills in behind it, and a failure is logged, not fatal.
/// </summary>
public sealed class WardListImportService(
    IServiceScopeFactory scopes,
    WardListImportSettings settings,
    ILogger<WardListImportService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Hand control back straight away so the rest of startup is not held up.
        await Task.Yield();

        try
        {
            var directory = settings.Directory;

            // The folder is created so there is somewhere obvious to put the files, and the names are
            // matched without regard to case: "Households.csv" is a different file from "households.csv" on Linux.
            Directory.CreateDirectory(directory);
            var waiting = Directory.EnumerateFiles(directory).ToList();
            string? Find(string name) => waiting.FirstOrDefault(f => string.Equals(Path.GetFileName(f), name, StringComparison.OrdinalIgnoreCase));
            var householdsCsv = Find(CsvImporter.HouseholdsFile);
            var peopleCsv = Find(CsvImporter.PeopleFile);

            if (householdsCsv is null || peopleCsv is null)
            {
                if (waiting.Count == 0)
                {
                    logger.LogInformation("Ward list import: no files waiting in {Directory}.", directory);
                }
                else
                {
                    // Say what was found, so a misnamed file is obvious from the log alone.
                    logger.LogWarning("Ward list import: nothing imported. {Directory} needs both {HouseholdsFile} and {PeopleFile} but holds: {Found}.",
                        directory, CsvImporter.HouseholdsFile, CsvImporter.PeopleFile, string.Join(", ", waiting.Select(Path.GetFileName)));
                }
                return;
            }

            logger.LogInformation("Ward list import: reading {Directory}.", directory);
            using var scope = scopes.CreateScope();
            var importer = scope.ServiceProvider.GetRequiredService<CsvImporter>();
            var result = await importer.ImportAsync(
                await File.ReadAllTextAsync(householdsCsv, stoppingToken),
                await File.ReadAllTextAsync(peopleCsv, stoppingToken),
                stoppingToken);

            logger.LogInformation("Ward list import from {Directory}: {Households} households and {People} people added.",
                directory, result.HouseholdsAdded, result.PeopleAdded);
            foreach (var problem in result.Problems) logger.LogWarning("Ward list import: {Problem}", problem);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            logger.LogInformation("Ward list import: stopped because the app is shutting down. It will carry on at the next start.");
        }
        catch (Exception error)
        {
            // The site stays up without the list; the log says why it did not load.
            logger.LogError(error, "Ward list import failed.");
        }
    }
}
