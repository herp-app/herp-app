import type { IAppFile } from "herp-types/app";
import * as tar from "tar-stream";
import AppError from "../../AppError.js";

/**
 * @file Read a tar stream that came out of an image.
 *
 * Everything here exists because the source is not trusted. An image is whatever somebody pushed to
 * a registry, and the whole point of reading it without running it is that nothing in it gets to
 * act. A tar that is unpacked carelessly acts anyway — it writes where it likes through `../`, it
 * plants symlinks, or it is simply enormous and takes the process down with it. So this never
 * touches the filesystem, ignores everything that is not a plain file, and stops at a size that no
 * honest bundle of configuration reaches. A caller can ask for only some files of a folder, then
 * the rest is skipped and does not count.
 */

/** Total decompressed bytes accepted from one archive. A bundle of config ymls is a few hundred KB. */
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

/** Entries accepted from one archive, so a million empty files cannot exhaust the heap either. */
const MAX_ENTRIES = 2000;

/** Extensions whose bytes must survive as bytes — decoding a png as utf8 destroys it. */
// svg is text, but travels as bytes on purpose: decoding a non-UTF-8 one through utf8 replaces
// what it cannot map, and the review would show different bytes than the package ships.
const BINARY_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];

const isBinaryFile = (name: string): boolean =>
    BINARY_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));


/**
 * Collect the regular files from a docker archive stream.
 *
 * Docker prefixes every entry with the basename of the path that was requested (asking for
 * `/srv/app/config` yields `config/entities/x.yml`), so that first segment is stripped: the caller
 * asked for a directory and gets names relative to it. Asking for a single file yields one entry
 * whose name is the file — nothing is stripped there, because there is nothing below it.
 *
 * `only` keeps the files it accepts, by that relative name. The others are skipped, and their
 * bytes do not count against the size limit.
 */
export async function readImageArchive(
    stream: NodeJS.ReadableStream,
    requested: string,
    only?: (name: string) => boolean,
): Promise<Array<IAppFile>> {
    const files: Array<IAppFile> = [];
    const extract = tar.extract();
    let totalBytes = 0;

    const prefix = requested.replace(/\/+$/, '').split('/').pop() ?? '';

    await new Promise<void>((resolve, reject) => {
        // `pipe` does not forward source errors to its destination: a daemon connection that drops
        // mid-transfer would leave the extractor waiting forever and this promise pending with it —
        // an install request that never answers. So the source is watched directly, and whichever
        // way the promise settles on an error, both streams are torn down instead of left flowing.
        const fail = (error: unknown) => {
            (stream as NodeJS.ReadableStream & { destroy?: (cause?: Error) => void }).destroy?.();
            extract.destroy();
            reject(error);
        };

        extract.on('entry', (header, entryStream, next) => {
            // Directories, symlinks, devices, hard links: nothing we read, and a symlink is how an
            // archive points somewhere it was never given access to.
            if (header.type !== 'file') {
                entryStream.resume();
                entryStream.on('end', next);
                return;
            }

            const name = relativeName(header.name, prefix);
            // A file the caller does not want is skipped before it counts against any limit.
            if (name === undefined || (only && !only(name)) || files.length >= MAX_ENTRIES) {
                entryStream.resume();
                entryStream.on('end', next);
                return;
            }

            const chunks: Array<Buffer> = [];
            entryStream.on('data', (chunk: Buffer) => {
                totalBytes += chunk.length;
                if (totalBytes > MAX_TOTAL_BYTES) {
                    fail(new AppError('badData', `The image holds more than ${MAX_TOTAL_BYTES / 1024 / 1024} MB below "${requested}" — that is not an app configuration.`));
                    return;
                }
                chunks.push(chunk);
            });
            entryStream.on('end', () => {
                const bytes = Buffer.concat(chunks);
                files.push(isBinaryFile(name)
                    ? { name, content: bytes.toString('base64'), encoding: 'base64' }
                    : { name, content: bytes.toString('utf8') });
                next();
            });
            entryStream.on('error', fail);
        });

        extract.on('finish', resolve);
        extract.on('error', fail);
        stream.on('error', fail);
        stream.pipe(extract);
    });

    return files;
}


/**
 * The entry's name relative to what was asked for, or `undefined` if it must not be read at all.
 *
 * A `..` segment is the classic way out of the directory one was given, and an absolute name is the
 * same trick without the walk. Neither can occur in an archive anybody built on purpose.
 */
function relativeName(entryName: string, prefix: string): string | undefined {
    const normalized = entryName.replace(/^\.\//, '');

    if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
        return undefined;
    }
    if (normalized === prefix) {
        // The requested path was a single file; its entry is the file itself.
        return prefix;
    }
    if (!normalized.startsWith(`${prefix}/`)) {
        return undefined;
    }

    const relative = normalized.slice(prefix.length + 1);
    return relative || undefined;
}
