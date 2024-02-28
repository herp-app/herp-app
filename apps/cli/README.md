# hERP CLI Tools

A package containing some useful tools that makes working with herp easier.

## Installation

`sudo npm install -g github:herp-app/herp-cli-tools`

## Usage

### URL Penetration

![penetration tool output](./assets/penetration.png)

A tool that calls a endpoint of herp a several times and tracks the response time. After calling it plots information about average time and a graph visualizing the times on each request.

Run:

````
herp-cli penetration -u <user> -p <password> -e <endpoint> 
````

### Content Generation

This tool generates fake data for each type of content by a given entity HerpId.

```
herp-cli  fakeContent -u <user> -p <password> -e <entityHid> -n <numberOfCreations>
```

for more options run `herp-cli penetration --help`

