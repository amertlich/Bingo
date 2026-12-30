# Spring Creek Ward Bingo

A bingo card for the ward, hosted at bingo.springcreekward.org. Everyone has a card, each
household shares one, and the home page shows anonymous ward totals and the messages people choose to share.

- `src/Bingo.Api` — ASP.NET Core API with a SQLite database. In production it also serves the built web app.
- `src/Bingo.Web` — React and TypeScript front end (Vite).
- `tests/Bingo.Api.Tests` — API and scoring tests.
- `data/sample` — a made-up ward list for local development.

## Run it locally

Needs the .NET 11 SDK and Node 22.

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
| `checklist` | Tick items off a list | Every item, any one item with `"completeWhen": "any"`, or a set number with `"completeAt": 2` |
| `counter` | Add to a running count | After the first one |

A goal can also carry these optional settings:

| Setting | What it does |
| --- | --- |
| `"scope": "household"` | Something a family does together, such as family home evening. It has one tally for the household, not one per person. |
| `"opens": "2027-02-25"` | The space shows "Opens Feb 25" and cannot be marked until that day. |
| `"closes": "2027-10-01"` | The last day the space can be marked. After it, what was marked stays and nothing can change. |
| `"replacedBy": "other-goal"` | After the closing date, a card that did not finish the space gets the other goal in its place. A card that did finish keeps the original. The other goal is listed under `goals` but not placed on the grid. |
| `"total": "Temple visits"` | Adds the goal's count to a figure with that label on the home page. Goals sharing a label are summed. |
| `"messages": true` | On a counter kept for each person, lets people write a few words about each one they add. See "Messages on lanterns". |

Dates are whole days in the ward's time zone, set by `timeZone` at the top of the file. `theme`,
also at the top, is the ward's theme for the year: the free space in the middle of the card shows
it. Remove it and the square reads "Free space".

There is a surprise in the middle square: tap it twice quickly and sunlight bursts out of it while BINGO
turns to a gold JESUS and a choir sings "Hallelujah", then the card goes back to normal. It is drawn with WebGL in
`src/Bingo.Web/src/components/sunburst.ts`; a browser without WebGL shows nothing.
The choir is `src/Bingo.Web/src/components/hallelujah.mp3`, a public domain (CC0) recording by Magixmusic from
[Creazilla](https://creazilla.com/media/audio/15407207/hallelujah). To use another, replace that file and
adjust the times at the top of `sunburst.ts` to its length.

To release a new space, replace a `null` in the grid with a goal id and add the goal; give it an
`opens` date to announce it ahead of time.

Changing the file needs a restart. Removing a goal or checklist item hides its progress without
deleting it.

## The printed card

The Print button under the ward card downloads `src/Bingo.Web/public/ward-bingo-card.pdf`, a one-page
letter-size card with an illustration for each space. It is a blank card, the same for everyone, with
no names or progress on it.

The PDF is made ahead of time, so **make it again after changing `goals.json`** and commit the result:

```sh
cd src/Bingo.Web
npm install --no-save playwright && npx playwright install chromium   # the first time only
npm run print-card
```

The illustrations are in `src/Bingo.Web/print-card/art.mjs`, by goal id. A new goal on the grid needs one
there, and the command stops and names any that are missing. The layout and wording are in `build.mjs`, in the same folder.
A goal with an `opens` date always prints "Opens Feb 25", and a goal's `replacedBy` is not printed.
A space that is not decided yet (`null`) prints as "Set your own goal", with lines to write one on.

## The link preview

When the site's address is shared in Messages, Slack and similar apps, they show the title,
description and picture set in `src/Bingo.Web/index.html`. The picture is
`src/Bingo.Web/public/og-image.png`, and its source is `src/Bingo.Web/share-image/share-image.html`.
To change it (next year's date or theme), edit the words in that file, open it in a browser at
1200x630, and save a screenshot over the PNG. Apps keep their own copy of a preview for a while,
so an old link may show the old picture.

The icon a phone shows when the site is saved to the home screen is
`public/apple-touch-icon.png`, the same small bingo card. Its source is
`share-image/touch-icon.html`, at 180x180.

## Messages on lanterns

When someone adds an act of service they can say what it was, in up to 200 characters. On the home
page, the 1000 acts of service card opens a night sky of lanterns that carry those messages. So does
tapping that space on the ward card twice, or the button in its details.
It is drawn with WebGL (three.js, in `src/Bingo.Web/src/lanterns`), and the same messages can be read
as a list, which is also what a browser without WebGL shows.

- **Anyone can read the messages**, signed in or not. They go up at once, with no review first.
- **Only people who are signed in see who wrote them**, and only when the writer ticked the box to
  include their name; the rest say "Anonymous". The name is shown as "Marta J.", because the
  sign-in search takes full names and the site never lists them. A visitor who is not signed in gets
  the words alone: the server does not send them any names. The writer's own household can always see
  which messages are theirs.
- Anyone in a household can remove that household's messages. The act stays counted.
- **To take down anyone's message**, tap it seven times quickly, on its lantern or in the list, and
  enter the six-digit creation code (`Bingo__HouseholdCreationCode`, described under "Signing in").
  This cannot be undone, and the act stays counted. Everyone who has the code can do this. With no
  code set, the taps do nothing.

The lanterns hang newest first when there is a message that device has not shown yet, and in a new random
order on each visit after that. The list is always newest first.

There are five lantern designs, each in a few colors, mixed through the sky. They are listed at the
bottom of `src/Bingo.Web/src/lanterns/designs.ts`; take one off that list to stop using it.
The Logan Utah Temple on the hill behind them is a 3D model built in `temple.ts`, in the same folder,
with its stonework generated there too. It turns as people move through the lanterns.

The sky holds the newest 1,000 messages, but only 26 lanterns are ever drawn. They are reused as people
float along, so more messages do not make it slower.

The temple takes the most work to draw, so each device is timed the first time it opens the lanterns:
first without the temple, then with it. If it makes the lanterns stutter it fades out again. The answer
is remembered for 30 days, and the "Hide temple" and "Show temple" button overrides it for good on that
device. The limits are set in `templeChoice.ts`.

## How progress is stored

The database holds plain facts about one person: a goal ticked, a checklist item ticked, or a
count. Goals a household does together are kept the same way, once for the household. Everything
else is worked out from those rows when it is asked for:

- A household's space is filled as soon as one member finishes it.
- Ward completion figures count a household once; counts (books read, acts of service) are per
  person, except for household goals, which are counted once per household.

So the metrics on the home page can change without migrating data.

## The ward list

The list comes from two CSV files:

```
households.csv:  Household,Pin
people.csv:      Household,FirstName,LastName,Pin
```

`Household` in `people.csv` must match a name in `households.csv`. Every person needs a first and a
last name, because that is how they find their card. PINs are four digits; keep
leading zeros. Shortly after it starts, the app imports both files from the `import` folder inside its data
folder, if they are there. The site comes up first and the list fills in behind it over the next
few seconds; if the app stops partway, the next start carries on from where it got to. The app
creates the folder, and the file names can be in any letter case. It only adds
households and people that are missing, so importing again never resets a PIN someone has changed.

Every start writes one line to the log saying what happened: how many households and people were
added, that no files were waiting, or that the folder holds files but not the two it needs (with
their names, so a misnamed file is easy to spot). Rows it had to skip (a missing column, a PIN that
is not four digits) are listed too.

The import never adds to a household that someone created from the sign-in page, even one with
the same name: that household belongs to whoever made it. Such rows are skipped and reported, and
giving the row a different household name imports it.

**Do not commit the real list.** It has names and PINs. `App_Data/` is ignored by git.

## Signing in

People find their card by entering their first and last name, in either order, then enter a PIN. The
search answers a full name only, so it never lists people the visitor did not already know. A person's PIN opens
their card and their household's card; a household PIN opens the household card only. Anyone
signed in to a household can mark progress for its members and add someone the list missed.

The site shows first names without middle names ("Marta", not "Marta Ann"), though the ward list's full
names are kept and still work for signing in. Two people in a household who share a first name are
shown with their middle names, and anyone added on the site is shown as they were typed.

PINs are stored hashed, and repeated wrong PINs lock a name for a while. Changing a PIN asks for
the current one and signs out every other device that used the old PIN.

When a name is not found, the sign-in page can offer to create a new household, for someone the
ward list missed entirely. That needs a six-digit creation code, which you set as the app setting
`Bingo__HouseholdCreationCode` and give to whoever needs it. With no code set, the option does not
appear.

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
