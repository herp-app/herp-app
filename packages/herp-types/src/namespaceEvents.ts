
export type  SystemEventsClient = {
    "nothing": boolean;
};

export type  SystemEventServer = {
    "bundles:update": Date;
    "menus:update": Date;
    "entities:update": Date;
    "personas:update": Date;
    "content:update": {id: string, date: Date};
 };