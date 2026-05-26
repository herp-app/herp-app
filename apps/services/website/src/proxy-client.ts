import type { ProxyNavPayload, ProxyPagePayload } from "./types.js";

export interface InboundItem {
    id: number;
    websiteId: string;
    formId: string;
    payload: unknown;
    submittedAt: string;
}

export class ProxyClient {
    constructor(private readonly baseUrl: string) {
        if (!baseUrl) {
            throw new Error("ProxyClient: baseUrl is required");
        }
        this.baseUrl = baseUrl.replace(/\/$/, "");
    }

    async fullSync(websiteId: string, pages: ProxyPagePayload[]): Promise<void> {
        await this.request(`/sync/${encodeURIComponent(websiteId)}`, {
            method: "POST",
            body: JSON.stringify({ pages }),
        });
    }

    async upsertPage(websiteId: string, page: ProxyPagePayload): Promise<void> {
        await this.request(
            `/sync/${encodeURIComponent(websiteId)}/pages/${encodeURIComponent(page.pageId)}`,
            {
                method: "POST",
                body: JSON.stringify({
                    slug: page.slug,
                    meta: page.meta,
                    blocks: page.blocks,
                }),
            },
        );
    }

    async deletePage(websiteId: string, pageId: string): Promise<void> {
        const res = await fetch(
            `${this.baseUrl}/sync/${encodeURIComponent(websiteId)}/pages/${encodeURIComponent(pageId)}`,
            { method: "DELETE" },
        );
        // 404 is acceptable - already gone.
        if (!res.ok && res.status !== 404) {
            throw new Error(
                `proxy DELETE /sync/${websiteId}/pages/${pageId}: HTTP ${res.status}`,
            );
        }
    }

    async listInbound(websiteId: string, limit = 100): Promise<InboundItem[]> {
        const data = await this.request<{ items: InboundItem[] }>(
            `/inbound/${encodeURIComponent(websiteId)}?limit=${limit}`,
            { method: "GET" },
        );
        return data.items;
    }

    async replaceAllNavs(
        websiteId: string,
        navs: ProxyNavPayload[],
    ): Promise<void> {
        await this.request(`/sync/${encodeURIComponent(websiteId)}/nav`, {
            method: "POST",
            body: JSON.stringify({ navs }),
        });
    }

    async ackInbound(websiteId: string, ids: number[]): Promise<number> {
        const data = await this.request<{ acked: number }>(
            `/inbound/${encodeURIComponent(websiteId)}/ack`,
            { method: "POST", body: JSON.stringify({ ids }) },
        );
        return data.acked;
    }

    private async request<T = unknown>(
        path: string,
        init: { method: string; body?: string },
    ): Promise<T> {
        const res = await fetch(`${this.baseUrl}${path}`, {
            method: init.method,
            headers: init.body
                ? { "content-type": "application/json", accept: "application/json" }
                : { accept: "application/json" },
            body: init.body,
        });
        if (!res.ok) {
            throw new Error(
                `proxy ${init.method} ${path}: HTTP ${res.status} ${res.statusText}`,
            );
        }
        return (await res.json()) as T;
    }
}
