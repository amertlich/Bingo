# Spring Creek Ward Bingo

A bingo card for the ward, hosted at bingo.springcreekward.org. Everyone has a card, each
household shares one, and the home page shows anonymous ward totals.

- `src/Bingo.Api` — ASP.NET Core API with a SQLite database. In production it also serves the built web app.
- `src/Bingo.Web` — React and TypeScript front end (Vite).
- `tests/Bingo.Api.Tests` — API and scoring tests.
- `data/sample` — a made-up ward list for local development.

## Run it locally

Needs the .NET 10 SDK and Node 22.

```sh
# Terminal 1: the API on http://localhost:5140
cd src/Bingo.Api
dotnet run

# Terminal 2: the web app on http://localhost:5173, forwarding /api to the API
cd src/Bingo.Web
npm install
npm run dev
```

The first run creates `src/Bingo.Api/App_Data/bingo.db` and loads the sample ward list. Sign in
as "Jensen, Marta" with PIN `0385`, or as "Jensen household" with PIN `1111`. Delete `App_Data`
to start again.

```sh
dotnet test                              # API tests
cd src/Bingo.Web && npm run lint         # front-end lint
```

## The card

`src/Bingo.Api/goals.json` defines the card: the 25 grid cells and each goal's wording. A grid
cell is a goal id, `"free"`, or `null` for a space that is not decided yet (shown as "Coming
soon"). A goal has one of three kinds:

| Kind | What people do | When the space is done |
| --- | --- | --- |
| `check` | Mark it done | When marked |
| `checklist` | Tick items off a list | Every item, or any one item with `"completeWhen": "any"` |
| `counter` | Add to a running count | After the first one |

Changing the file needs a restart. Removing a goal or checklist item hides its progress without
deleting it.

## How progress is stored

The database holds plain facts about one person: a goal ticked, a checklist item ticked, or a
count. Everything else is worked out from those rows when it is asked for:

- A household's space is filled as soon as one member finishes it.
- Ward completion figures count a household once; counts (books read, acts of service) are per person.

So the metrics on the home page can change without migrating data.

## The ward list

The list comes from two CSV files:

```
households.csv:  Household,Pin
people.csv:      Household,FirstName,LastName,Pin
```

`Household` in `people.csv` must match a name in `households.csv`. PINs are four digits; keep
leading zeros. At startup the app imports both files from the `import` folder inside its data
folder, if they are there. It only adds households and people that are missing, so importing
again never resets a PIN someone has changed. Problems (a missing column, a PIN that is not four
digits) are written to the log.

**Do not commit the real list.** It has names and PINs. `App_Data/` is ignored by git.

## Signing in

People find their name or household by typing part of it, then enter a PIN. A person's PIN opens
their card and their household's card; a household PIN opens the household card only. Anyone
signed in to a household can mark progress for its members and add someone the list missed.

PINs are hashed, but with only 10,000 possibilities the hash is not what protects them. Five
wrong PINs lock that name for 15 minutes; the count is kept in the database, so guesses sent at
the same moment cannot slip past it.

Changing a PIN asks for the current one and signs out every other device that used the old PIN.

The name search and sign-in are also limited per address (`Bingo:SearchesPerMinute`,
`Bingo:SignInsPerMinute`). The limits are generous because a whole congregation on the
meetinghouse Wi-Fi shares one address.

## Deploying to Azure App Service

```sh
cd src/Bingo.Web && npm ci && npm run build     # builds into src/Bingo.Api/wwwroot
cd ../.. && dotnet publish src/Bingo.Api -c Release -o publish
```

Deploy the `publish` folder. On App Service the data folder defaults to `/home/data/bingo`,
which survives deploys; set `Bingo__DataDirectory` to move it. Put the two CSV files in
`/home/data/bingo/import` and restart to load the ward list.

SQLite on App Service has two limits to respect:

- Run a single instance. Do not scale out.
- `/home` is a network share. The app keeps SQLite out of WAL mode for that reason and logs an
  error at startup if it cannot. Test a few people marking spaces at once on the real App Service
  early, and move to Azure SQL if writes fail.

The per-address limits rely on App Service passing the caller's address in `X-Forwarded-For`.
After the first deploy, check that sign-in attempts from two networks are counted separately.
