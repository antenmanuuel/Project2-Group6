# Anna Johnson Flooring

CSC 6710 – Project 2, Group 6. A website for a flooring sales and installation business.

Built with React (Vite, Tailwind) on the frontend and Node.js (Express) with MySQL on the backend.

## Partners

- Anten Manuuel
- Akriti Mahto

## Requirements

- Node.js 22.9 or newer
- MySQL 8 or newer, running locally

## Installing the requirements

**macOS** (using [Homebrew](https://brew.sh)):

```bash
brew install node mysql
brew services start mysql
mysql_secure_installation   # set your MySQL root password
```

**Windows:**

1. Install Node.js (LTS) from https://nodejs.org
2. Install MySQL with the MySQL Installer from https://dev.mysql.com/downloads/installer/ and set a root password during setup. MySQL then runs as a Windows service.

**MySQL Workbench** (optional, for viewing the database):

- macOS: `brew install --cask mysqlworkbench`, or download it from https://dev.mysql.com/downloads/workbench/
- Windows: select MySQL Workbench in the MySQL Installer, or download it from https://dev.mysql.com/downloads/workbench/

To connect, create a connection with host `localhost`, port `3306`, user `root` and your MySQL password, then open the `anna_flooring_db` schema.

Check that both are installed:

```bash
node -v
mysql --version
```

## Initial project setup

Do this once, after cloning.

1. Clone the repo:

   ```bash
   git clone https://github.com/antenmanuuel/Project2-Group6.git
   cd Project2-Group6
   ```

2. Copy `server/.env.example` to `server/.env`.
3. In `server/.env`, set `DB_PASSWORD` to your MySQL password and `JWT_SECRET` to a random string. You can generate one with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

4. Install packages and create the database:

   ```bash
   npm run setup
   ```

5. Load the demo data (catalog products and demo clients, so every report has results):

   ```bash
   npm run db:demo
   ```

## Running the app

```bash
npm run dev
```

Then open http://localhost:5173 and log in with one of the test accounts below. The server runs on http://localhost:5050.

## Scripts

Run these from the project root:

| Command | What it does |
|---|---|
| `npm run setup` | First-time setup: installs all packages and creates the database |
| `npm run dev` | Starts the website and the server |
| `npm run db:setup` | Creates the database, tables and admin account. Safe to run again |
| `npm run db:demo` | Adds catalog products and demo clients with requests, quotes, orders and bills. Running it again resets the demo clients |
| `npm run install:all` | Installs packages only |
| `npm run build` | Builds the website for production |

## Working with branches

Each partner works on their own branch, and changes reach `main` only through a pull request.

| Partner | Branch |
|---|---|
| Anten | `anten` |
| Akriti | `akriti` |

**First time:** switch to your branch (use your own branch name).

```bash
git fetch
git switch akriti
```

**Every day:**

1. Make sure you're on your branch: `git branch --show-current`.
2. Pull in the latest `main` before you start:

   ```bash
   git fetch
   git merge origin/main
   ```

3. Commit and push your work. It goes to your branch only.

   ```bash
   git add <files>
   git commit -m "Short message"
   git push
   ```

4. When a feature is ready, open a pull request from your branch into `main` on GitHub. The other partner reviews it and merges it.

Never commit or push directly to `main`.

If a pull request changes `server/sql/schema.sql`, the other partner needs to reset their database after merging (see below).

## Resetting the database

`npm run db:setup` creates missing tables but doesn't change existing ones. After a schema change, drop the database and set it up again (this deletes all local data):

```bash
mysql -u root -p -e "DROP DATABASE anna_flooring_db"
npm run db:setup
npm run db:demo
```

## Test accounts

| Role | Email | Password |
|---|---|---|
| Admin (Anna) | `annajohnson@flooring.com` | `Anna@12345` |
| Demo clients (after `npm run db:demo`) | `maria.garcia@demo.com`, `david.kim@demo.com`, `priya.patel@demo.com`, `tom.becker@demo.com`, `lisa.chen@demo.com`, `kevin.wright@demo.com`, `robert.brown@demo.com`, `emily.davis@demo.com`, `james.wilson@demo.com` | `Demo@12345` |

New clients register on the website and can log in once Anna approves them on the Clients page. To pay a bill, use a test card such as `4242 4242 4242 4242` with any future expiry and any 3-digit CVV. Only the last 4 digits are saved.

## Project structure

```text
Project2-Group6/
  client/                 website (React)
    public/               favicon
    src/
      api/                API client
      assets/             images
      auth/               login state
      components/         shared UI pieces
        admin/            admin layout
      pages/              general pages
        admin/            Anna's pages
        client/           client pages
  server/                 API (Express, MySQL)
    scripts/              database setup and demo data
      demo-images/        demo product photos
    sql/                  schema.sql
    src/                  server code
      routes/             API routes
    uploads/              uploaded photos (not in git)
  package.json            project scripts
  README.md               this file
  sql.txt                 all SQL queries
```
