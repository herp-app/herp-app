import { Avatar, Breadcrumbs, Button, Divider, Icon, Link, PageHeader, Skeleton, Stack, Text } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./PageHeaderSection.module.css";

/**
 * @file Gallery section of the herp-ui PageHeader with Breadcrumbs, plus Divider and Skeleton: the
 * list page head (path, title, actions), the variant detail head (picture, title, meta with the
 * parent record, actions), the small head of an embedded page and the loading state, then the
 * Breadcrumbs, Divider and Skeleton pieces on their own.
 */

export function PageHeaderSection() {
    return (
        <>
            <TileGroup title="PageHeader">
                <Stack spacing={2}>
                    <div className={styles.frame}>
                        <PageHeader
                            breadcrumb={<Breadcrumbs aria-label="Breadcrumb"><Link href="#page" color="muted" underline="hover">General</Link><span>Orders</span></Breadcrumbs>}
                            title="Orders"
                            actions={
                                <>
                                    <Button variant="outlined" startIcon={<Icon name="file_download" size="md" />}>Export</Button>
                                    <Button variant="contained" startIcon={<Icon name="add" size="md" />}>Create order</Button>
                                </>
                            }
                        />
                    </div>
                    <div className={styles.frame}>
                        <PageHeader
                            media={<Avatar size="large" variant="rounded"><Icon name="image" size="md" /></Avatar>}
                            title="Beschriftung Ethernet Kabel, 57+Lam., 52 Stk."
                            meta={<Text variant="caption" color="muted" component="span">Variants · Variant of <Link href="#page">Aufkleber bedruckt + laminiert</Link> (10-P00001)</Text>}
                            actions={
                                <>
                                    <Button startIcon={<Icon name="calculate" size="md" />}>Calculate price table</Button>
                                    <Button variant="contained" startIcon={<Icon name="edit" size="md" />}>Edit</Button>
                                </>
                            }
                        />
                    </div>
                    <div className={styles.frame}>
                        <PageHeader
                            size="small"
                            titleComponent="h2"
                            title="Small (embedded in a list + detail page): 1000000001"
                            subtitle="The heading style instead of the title style"
                            actions={<Button size="small" startIcon={<Icon name="edit" size="md" />}>Edit</Button>}
                        />
                    </div>
                    <div className={styles.frame} aria-busy="true">
                        <PageHeader
                            media={<Skeleton variant="rounded" width={40} height={40} />}
                            title={<Skeleton width={320} height={24} />}
                            meta={<Skeleton width={200} />}
                        />
                    </div>
                </Stack>
            </TileGroup>
            <TileGroup title="Breadcrumbs, Divider, Skeleton">
                <TileGrid>
                    <Tile name="Breadcrumbs, custom separator">
                        <Breadcrumbs aria-label="Breadcrumb" separator={<Icon name="chevron_right" size="sm" />}>
                            <Link href="#page" color="muted" underline="hover">Masterdata</Link>
                            <Link href="#page" color="muted" underline="hover">Variants</Link>
                            <span>1000000001</span>
                        </Breadcrumbs>
                    </Tile>
                    <Tile name="Divider, horizontal and vertical">
                        <Stack spacing={1} className={styles.fill}>
                            <Text>Above</Text>
                            <Divider />
                            <Stack direction="row" spacing={1} alignItems="center">
                                <Button size="small">Cut</Button>
                                <Divider orientation="vertical" flexItem />
                                <Button size="small">Paste</Button>
                            </Stack>
                        </Stack>
                    </Tile>
                    <Tile name="Skeleton: text, rounded, circular">
                        <Stack spacing={1} className={styles.fill}>
                            <Skeleton />
                            <Skeleton width="60%" />
                            <Stack direction="row" spacing={1} alignItems="center">
                                <Skeleton variant="circular" />
                                <Skeleton variant="rounded" height={32} />
                            </Stack>
                        </Stack>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
