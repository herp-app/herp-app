# herp server

A server providing endpoints for entities configured via a simple file configuration model.

## Installation

````bash
npm install
````

## Develop

### Run the server

Follow the install instructions on [our Documentation page](http://herp.app/docs/tutorial/installation/)


The developer server watches for filechanges and reloads the server every time.

```bash
npm start
```

#### Add an admin account

Insert the following document to the users_users collection in monbodb:

````
{
    "email" : "admin@example.com",
    "password" : "$2a$08$LHiB8sWySyUgMIKOt5UVOu.p2hwc5wmyg8r0ATsEkX4oXwgiVaeGu",
}
````

The Account to login is:

**Email:** admin@example.com

**Password:** admin


### Linting

The api is checked with eslint. The rules are in *eslint.config.js*, and the eslint extension of VSCode shows a problem while you type. A pull request with a lint error does not pass.

````bash
pnpm run lint            # check
pnpm run lint:fix        # check, and fix what eslint can fix itself (braces, semicolons, spacing)
pnpm run lint:prune      # after you fixed an old spot: take it off the list of known spots
pnpm run test:lint-rules # the tests of our own rules in eslint/
````

Three kinds of rules are on:

- **Style and safety**, as tslint checked them before: braces around every block, `===`, semicolons, spacing, no bitwise operators, `for in` with a guard.
- **No `any`.**
- **Rules for new code**, so that one process can later serve more than one herp instance:
  - No mutable state at the top level of a module (`let`, or a `Map`, `Set`, array or object that starts empty). State lives in a service.
  - No `X.getInstance()` at the top level of a module. Call it inside the function that needs it. Definition registries are the exception, they are listed in *eslint.config.js*.
  - `nconf` is only imported in `src/serverconfig`.
  - The `FileAdapter` is only imported by adapters. Configuration is found by type, bundle and name.
  - No `setInterval`. Repeating work will start through one scheduler helper.

**The list of known spots.** The spots that broke a rule on the day it was switched on are listed in *eslint-suppressions.json*. They stay allowed, so old code is not blocked. A new spot fails. When you fix a listed spot, eslint tells you that the list is out of date, and `pnpm run lint:prune` shortens it. The list may only get shorter. Do not add to it to get new code through.

### Test the server

The tests needs a database running for E2E Tests.

````bash
npm test
````

Test coverage report will be created in the *coverage* folder. Open the index.html file to browse through the coverage status.

### Automated documentation

The application is documented via DocBlocks for developers. The following command generates the docs.

```bash
npm run docs
```

DocTags can be found [here](http://typedoc.org/guides/doccomments/). To browse the docs oben the *index.html* file inside *docs* directory.

## Build application

To get a production build run the following command:

````bash
npm run build
````