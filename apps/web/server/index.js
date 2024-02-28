const express = require('express');
const nconf = require('nconf');
const path = require('path');
const fs = require('fs');

const app = express();
const port = 3000;
const buildFolder = '../build';


nconf.argv();
nconf.env({
    separator: '__',
    lowerCase: true,
});

nconf.file(path.join(__dirname, `default.json`));

// #4 load configuration file based on env
const configPath = path.join(__dirname, `configuration/config.${process.env.NODE_ENV}.json`);
if (fs.existsSync(configPath)) {
    nconf.file(configPath);
}

const CONFIGURATION = nconf.get("herp");

// treat the index.html as a template and substitute the value
// at runtime
app.set('views', path.join(__dirname, buildFolder));

app.engine('html', require('ejs').renderFile);

app.use(
  '/static',
  express.static(path.join(__dirname, `${buildFolder}/static`)),
);

app.use(
  '/favicon.ico',
  express.static(path.join(__dirname, `${buildFolder}/favicon.ico`)),
);

app.get("*", function(req, res) {
  res.render('index.html', { CONFIGURATION: encodeURI(JSON.stringify(CONFIGURATION)) });
});

app.use(['/'], express.static(path.join(__dirname, buildFolder)));

app.listen(port, () => console.log(`hERP frontend listening on port ${port}!`));