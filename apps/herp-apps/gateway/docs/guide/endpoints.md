---
title: Set up an endpoint
---

# Set up an endpoint

Endpoints are `endpoint` records in the setup persona, under **API Gateway → Endpoints**. Each
endpoint has:

- a path: one lowercase segment, unique,
- a label and a description for the api docs,
- the roles and users that may call it (none means nobody),
- its kind: **Data** or **Action**.

A **Data** endpoint works on one target entity and allows some of these operations: list, read
one, create and change. An **Action** endpoint starts a workflow through its manual trigger.

Every call runs as the calling user, so the rights of that user apply on top of the endpoint's own
check. Next: [call an endpoint](calls.md). Back to the [start](../index.md).
