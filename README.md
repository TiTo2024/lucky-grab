# Lucky Grab

A QR-controlled claw-machine game. The display and phone controller are static
pages; Vercel Functions provide the API, and Neon PostgreSQL stores rooms,
players, prize inventory, and win records. Game updates use HTTP polling, so no
persistent WebSocket server is required.

## Run locally

Requirements: Node.js 24.x, a Neon PostgreSQL database, and the Vercel
CLI (installed with the project dependencies).

1. Copy the pooled Neon connection string into `.env.local` at the project
   root. Use this format, replacing the placeholder locally:

   ```dotenv
   DATABASE_URL="your-pooled-neon-connection-string"
   ADMIN_TOKEN="your-long-random-admin-token"
   ```

   Keep `.env.local` private; it is ignored by Git.
2. Install dependencies and initialize the database:

   ```sh
   npm install
   npm run db:setup
   ```

   The setup is safe to rerun. It creates the required schema and seeds
   `prizes.json` only if the database has no prizes. On the first run, it also
   imports remaining stock from `data/prize-state.json` if Neon has no win
   records; later runs never overwrite Neon inventory.
3. Start the local Vercel environment:

   ```sh
   npx vercel login
   npm run dev
   ```

   Link the project with `npx vercel link` if prompted. Open the URL printed by
   Vercel CLI. The main screen, controller, and admin page are served from
   `public/`.

## Deploy to Vercel

1. Push the project to a GitHub repository and import it in the Vercel
   Dashboard.
2. Use the repository root as the project root. Set the framework preset to
   **Other**, leave the build command empty, and set the output directory to
   `public`. `vercel.json` also declares this output directory.
3. In **Project Settings → Environment Variables**, add:
   - `DATABASE_URL`: the pooled Neon connection string.
   - `ADMIN_TOKEN`: a long, random secret used to authorize prize edits and
     restocking.
   Add both for the environments you will use, then redeploy.
4. Initialize the Neon schema once from a trusted local machine with
   `.env.local` configured:

   ```sh
   npm run db:setup
   ```

5. Open the Vercel deployment URL. Use `/` for the display,
   `/controller.html?room=ROOMCODE` for a phone, and `/admin.html` for
   administration. The display generates a QR code with its room URL.

The database URL is required in both local `.env.local` and Vercel's
Environment Variables; local environment files are not deployed. Do not put
database credentials in source code or commit `.env.local`.

## Data and administration

- Each Neon database is shared by the app. Players join a room by name; wins
  record the player's name, prize, room, and win timestamp.
- Prize stock is decremented in the same PostgreSQL statement that records a
  win, preventing concurrent claims from consuming the last item more than
  once.
- Prize administration requires the `ADMIN_TOKEN` configured in Vercel. The
  admin page asks for this token when saving or restocking prizes.
- Recent wins and prize stock are read from Neon. GitHub Pages/static-only
  hosting is not supported for multiplayer or persistence.

## Checks

```sh
npm run db:setup
npm run test:integration
```

The integration test uses a uniquely named temporary room and prize, checks
that concurrent claims produce only one win, and removes its test data.
