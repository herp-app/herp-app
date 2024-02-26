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

To keep the code almost the same between developers a linter take care of strict writing. VSCode automatically takes the compliance in the *tslint.json* file and give notice if you are not in line with the defined ruleset.

The following command will check your code against the defined compliance. A PullRequest without correct syntax is not possible.

````bash
gulp tslint
````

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