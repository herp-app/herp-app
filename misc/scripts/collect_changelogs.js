var path = require('path'),
fs = require('fs');

function fromDir(startPath, filter, callback) {

    //console.log('Starting from dir '+startPath+'/');

    if (!fs.existsSync(startPath)) {
        console.log("no dir ", startPath);
        return;
    }

    var files = fs.readdirSync(startPath);
    for (var i = 0; i < files.length; i++) {
        var filename = path.join(startPath, files[i]);
        var stat = fs.lstatSync(filename);
        if (stat.isDirectory() && files[i] !== "node_modules") {
            fromDir(filename, filter, callback); //recurse
        } else if (filter.test(filename)) callback(filename);
    };
};

var output = "";
var changelogList = [];
fromDir('./apps', /CHANGELOG.md$/, function(filename) {
    changelogList.push(filename);
});

for (const changelog of changelogList) {
    var content = fs.readFileSync(changelog, {encoding: "utf-8"});
    output += `${content}\n`;
}

console.log(JSON.stringify(output.substring(0, 60000)));