# herp

herp is like a CMS for your company. You describe your data and your processes, and herp gives you the forms, lists, search and automation for them. It works for the office and for manufacturing.

You do not write code to change what herp does. The structure lives in configuration files and in the designers of the web app.

## Features

- **Your own data model.** Create entities with fields and links between them. No database work needed.
- **Forms, lists, views and dashboards.** Build them in the designer and put them into your own menus.
- **Workflows.** Automate your processes: react to changes, run on a schedule, ask a user for input.
- **Search and filters.** Full-text search over all content.
- **Work together.** Several users edit the same form at the same time. Comments, notifications and a timeline per record.
- **Versions.** See who changed what, and when.
- **Roles and permissions.** Decide per role what a user can see and do.
- **Files.** Store files and images next to your records.
- **Languages.** The interface can be translated.
- **Secrets.** Passwords and api keys are stored encrypted.
- **Apps.** Extend herp with apps. Each app runs in its own Docker container and herp installs and updates it for you.
- **herp Cloud.** Reach your instance from outside without opening your network.

### Apps in this repository

| App | What it does |
| --- | --- |
| `ai` | Connects LLM providers and adds an AI Prompt node to workflows |
| `email` | Mailboxes, mails and conversations, sends and receives mail |
| `pdf` | Renders documents like offers or labels to PDF |
| `gateway` | Publishes your data and actions as a REST api with OpenAPI docs |
| `mcp` | Offers AI tasks as MCP tools for LLM clients |
| `webdav` | Serves herp content as a WebDAV file system |
| `integrator` | Syncs herp with other databases |
| `ordermanagement` | Prices from price tables, price rules and the tax matrix |
| `shipping` | Manages parcels and calculates shipping costs |
| `backup` | Scheduled database and file backups of your machines to SMB or S3 storage |

The apps in [apps/herp-ee](apps/herp-ee) will be part of a later enterprise edition:

| App | What it does |
| --- | --- |
| `website` | Publishes site and page entities to a website (in development) |

## Installation

herp runs with Docker. You need Docker with the compose plugin.

The stack has three containers: the herp core (api and web app in one image), MongoDB and Meilisearch.

1. Copy the [deploy/](deploy/) folder to your server and go into it.

2. Create the `.env` file and set a long random `MEILI_MASTER_KEY`:

   ```bash
   cp .env.example .env
   ```

3. Open `config.production.json` and set two values:
   - `server.jwtSecret`: a long random secret
   - `search.apiKey`: the same value as `MEILI_MASTER_KEY`

4. Create the folder for your configuration:

   ```bash
   mkdir configurations
   ```

5. Start the stack:

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env up -d
   ```

6. Open `http://localhost:5050` and create the first admin user.

To let herp install and update apps, mount the Docker socket into the core. The comment in [docker-compose.prod.yml](deploy/docker-compose.prod.yml) shows how.

### Update

```bash
docker compose -f docker-compose.prod.yml --env-file .env pull
docker compose -f docker-compose.prod.yml --env-file .env up -d
```

herp runs the needed migrations on the next start. Your data stays in the Docker volumes.

### Backup

Back up the volumes `herp-data`, `mongo-data`, `meili-data` and the `configurations` folder. Read [deploy/README.md](deploy/README.md) before you back up `herp-keys` and `herp-secrets`, they have special rules.

## Documentation

- [deploy/README.md](deploy/README.md): all details about the Docker setup
- [docs/DEPLOY.md](docs/DEPLOY.md): how to build and ship a release
- [docs/RELEASING.md](docs/RELEASING.md): versioning, changesets and how a release is cut

## License

See [LICENSE.md](LICENSE.md).
