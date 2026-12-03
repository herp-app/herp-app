import { Badge, Icon, IconButton, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Badge: on an IconButton in each colour, the cap at `max`, the
 * dot, the pulsing dot (waves every 2 seconds), and the merged inbox of the app bar proposal (red count = open tasks, dot = unread updates).
 */

export function BadgeSection() {
    return (
        <>
            <TileGroup title="Colours and content">
                <TileGrid width="narrow">
                    <Tile name="error (default)">
                        <Badge badgeContent={2}>
                            <Tooltip title="Inbox: 2 tasks"><IconButton><Icon name="notifications_none" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="primary">
                        <Badge badgeContent={5} color="primary">
                            <Tooltip title="5 comments"><IconButton><Icon name="chat_bubble_outline" size="md" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="neutral">
                        <Badge badgeContent={12} color="neutral">
                            <Tooltip title="12 attachments"><IconButton><Icon name="attach_file" size="md" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="max 99">
                        <Badge badgeContent={240}>
                            <Tooltip title="240 open tasks"><IconButton><Icon name="task_alt" size="md" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="dot">
                        <Badge variant="dot" color="primary">
                            <Tooltip title="Unread updates"><IconButton><Icon name="notifications_none" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="dot pulse">
                        <Badge variant="dot" color="primary" pulse>
                            <Tooltip title="Something new"><IconButton><Icon name="search" size="md" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="dot bottom-right">
                        <Badge variant="dot" color="primary" anchorOrigin={{ vertical: "bottom", horizontal: "right" }}>
                            <Tooltip title="Unread updates"><IconButton><Icon name="notifications_none" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                    <Tile name="merged inbox">
                        <Badge badgeContent={2}>
                            <Badge variant="dot" color="primary" anchorOrigin={{ vertical: "bottom", horizontal: "right" }}>
                                <Tooltip title="Inbox: 2 tasks, 3 new notifications"><IconButton><Icon name="notifications_none" /></IconButton></Tooltip>
                            </Badge>
                        </Badge>
                    </Tile>
                    <Tile name="0 (hidden)">
                        <Badge badgeContent={0}>
                            <Tooltip title="No tasks"><IconButton><Icon name="notifications_none" /></IconButton></Tooltip>
                        </Badge>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
