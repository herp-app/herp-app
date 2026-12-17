<p align="center">
  <a href="https://herp.app"><img src="docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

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
| `shipping` | Delivery notes for orders (in development) |
| `backup` | Scheduled database and file backups of your machines to SMB or S3 storage |

The apps in [apps/herp-ee](apps/herp-ee) will be part of a later enterprise edition:

| App | What it does |
| --- | --- |
| `website` | Publishes site and page entities to a website (in development) |

## Installation

herp runs with Docker Compose on your own server. The stack has three containers: the herp core (api
and web app in one image, [`herpapp/herp-app`](https://hub.docker.com/r/herpapp/herp-app)), MongoDB
and Meilisearch.

**[Install hERP](https://herp.app/docs/install)** has the compose file and every step: the first
start, the first administrator, updates and backups. [Install an
app](https://herp.app/docs/install-app) shows how to add apps afterwards.

## Documentation

- [herp.app/docs](https://herp.app/docs): how to install and use herp
- [docs/DEPLOY.md](docs/DEPLOY.md): how to build and test your own image
- [docs/RELEASING.md](docs/RELEASING.md): versioning, changesets and how a release is cut

## Contributing

Bug reports, ideas and pull requests are welcome, [CONTRIBUTING.md](CONTRIBUTING.md) explains how.
Please report security problems privately, see [SECURITY.md](SECURITY.md).

## License

herp is source available under the [Functional Source License](https://fsl.software) (FSL-1.1-ALv2).
You may use, change and share it for any purpose except offering it to others as a competing
commercial product or service, for example selling a renamed herp or running it as a paid SaaS.
Running herp for your own company, and services like installing or adapting herp for a customer,
are allowed. Two years after each release, that release also becomes available under the Apache
License 2.0.

- The core, the apps in [apps/herp-apps](apps/herp-apps), the CLI and the mobile app are under the FSL.
- The packages in [packages](packages), the SDK for app developers among them, are under the
  Apache License 2.0, so your own apps can use any license. Only herp-core, the code the core
  shares with the phone app and herp Cloud, and herp-mcp, the shared code of herp's own MCP apps,
  are under the FSL.
- The apps in [apps/herp-ee](apps/herp-ee) are under the herp Enterprise License: free to read,
  develop and test, production use needs a subscription.

The exact terms are in [LICENSE.md](LICENSE.md). They give no right to use the names and logos
"herp" and "hERP" for your own product or service.
