# Herp Service

This package enables an easy way to bootstrap a herp service. It defines specific endpoints for registering and installing the service. It also provides simple ways to add tasks and workflow nodes to the service.

## Installing

Package is not released yet. Information will follow

## Usage

### Minimal Service

To get a minimal Service with a webserver and connection to a herp.

First step is to define relevant configuration of the service like the name, description or version. Generate your own _hid with the `herp-cli hid` tool. Copy the hexcode in _hid. Never change
the _hid because this is the unique key of your service. A version change will be detected in herp.

Have a look into the example file in [src/examples/simple_service.ts](./src/examples/simple_service.ts)


### Adding Tasks

Tasks are jobs that can be started from herp. Typical tasks are restart, clear cache, do a sync or whatever. The following code will create a task:

```

```


### Adding Workflow Nodes

The Workflow System in herp is node based. Each service can register infinite nodes to the service. A user can then use these nodes to integrate your functionalities into their herp instance.



### Creating an User Interface

Add an endpoint that show a ui like in herp. This endpoint can be included with an LayoutEmbedded component.

Install all dependencies:

````
pnpm add next@13.4 react@18 react-dom@18 @fastify/nextjs
````
