/**
 * LoreBase's keys: the keys VectFox's LoreBase has its model write for each lorebook entry the user turns on, kept in
 * Qdrant (plan D15 and D17 of lorebook-semantic-overhaul-passage-index.md). One collection with no vectors holds a
 * point per entry: the SillyTavern user who owns the book (the indexed tenant), the book's name, the entry's uid, its
 * title when the write gave one (D11 of vectfox-multi-collection-per-chat.md), its keys, an empty list when the model
 * found nothing in the entry to key, and its description when the write gave one: a line saying what the entry is and
 * when a reply needs it, which High Accuracy's pick reads beside the title and keys (T49 of InternalProject/Vectfox/
 * plans/lorebase-vector-test.md). Each user reads, writes, counts and deletes only their own points, as two users may
 * hold books of the same name. The collection is made by the first request that needs it, and made again, empty, by a
 * request that finds it deleted (qdrant-own-collections.js).
 */

import crypto from 'node:crypto';
import { LOREBASE_KEYS_COLLECTION } from './qdrant-backend.js';
import { createOwnCollection } from './qdrant-own-collections.js';

const USER_FIELD = 'user';
const BOOK_FIELD = 'book';
// The user, the tenant every request filters on, and the book a read, a count or a delete filters on.
const KEYS_INDEXES = Object.freeze([
    [USER_FIELD, { type: 'keyword', is_tenant: true }],
    [BOOK_FIELD, { type: 'keyword' }],
]);
// Qdrant takes this many points in one upsert comfortably, and a book of 313 entries goes in two.
const POINTS_PER_WRITE = 256;
const POINTS_PER_READ = 1000;
// Limits on what one request may hold, so it cannot fill Qdrant with junk.
const MOST_ENTRIES_PER_WRITE = 2000;
const MOST_KEYS_PER_ENTRY = 200;
const LONGEST_KEY = 300;
const LONGEST_NAME = 500;
// An entry's title is SillyTavern's Title/Memo field, which some books fill with a sentence or two.
const LONGEST_TITLE = 2000;
// LoreBase's model writes a description of at most 20 words; the user may edit it longer.
const LONGEST_DESCRIPTION = 2000;
const MOST_BOOKS_PER_REQUEST = 2000;
// The most books one count lists. A facet answer this long may be cut, so the count refuses rather than miss some.
const MOST_BOOKS_COUNTED = 10000;

/**
 * The point ID of one entry's keys: a UUID from the user, the book and the uid, so writing an entry's keys again
 * replaces its point.
 * @param {string} user
 * @param {string} book
 * @param {string} uid
 * @returns {string}
 */
export function keysPointId(user, book, uid) {
    const hex = crypto.createHash('sha256').update(`${user}\u0000${book}\u0000${uid}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function assertName(value, what) {
    if (typeof value !== 'string' || !value.trim() || value.length > LONGEST_NAME) {
        throw new RangeError(`${what} must be a name of 1 to ${LONGEST_NAME} characters.`);
    }
}

/**
 * The entries of a write, checked: each with a uid, a list of up to 200 keys, every key a short string, and its title
 * and its description when the write gives them; an empty list is an entry the model found nothing in to key.
 * @param {unknown} entries
 * @returns {Array<{uid: string, keys: string[], title?: string, description?: string}>}
 * @throws {RangeError} When the write holds anything else
 */
function checkedEntries(entries) {
    if (!Array.isArray(entries) || !entries.length || entries.length > MOST_ENTRIES_PER_WRITE) {
        throw new RangeError(`entries must list 1 to ${MOST_ENTRIES_PER_WRITE} entries.`);
    }
    return entries.map(entry => {
        const uid = String(entry?.uid ?? '');
        assertName(uid, 'An entry\'s uid');
        const keys = entry?.keys;
        if (!Array.isArray(keys) || keys.length > MOST_KEYS_PER_ENTRY
            || keys.some(key => typeof key !== 'string' || !key.trim() || key.length > LONGEST_KEY)) {
            throw new RangeError(`Entry ${uid}'s keys must be 0 to ${MOST_KEYS_PER_ENTRY} strings of up to ${LONGEST_KEY} characters.`);
        }
        const { title, description } = entry;
        if (title !== undefined && (typeof title !== 'string' || title.length > LONGEST_TITLE)) {
            throw new RangeError(`Entry ${uid}'s title must be a string of up to ${LONGEST_TITLE} characters.`);
        }
        if (description !== undefined && (typeof description !== 'string' || description.length > LONGEST_DESCRIPTION)) {
            throw new RangeError(`Entry ${uid}'s description must be a string of up to ${LONGEST_DESCRIPTION} characters.`);
        }
        return { uid, keys, ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }) };
    });
}

/**
 * The keys collection on the backend's Qdrant, with no vectors and its tenant and book fields indexed
 * (qdrant-own-collections.js).
 * @param {object} backend - The Qdrant backend, initialized
 * @returns {{request: Function}} Sends a request on the collection, making it first where it is not there
 * @throws {Error} When Qdrant is not set up
 */
function keysCollectionOf(backend) {
    if (!backend.baseUrl) throw new Error('Qdrant is not set up, and LoreBase keeps its keys in Qdrant.');
    backend._loreKeysCollection ??= createOwnCollection(backend, LOREBASE_KEYS_COLLECTION, KEYS_INDEXES);
    return backend._loreKeysCollection;
}

/**
 * Write the keys of some of a book's entries, each with its title and its description when given, replacing any they
 * had: an entry written with no title or no description keeps none.
 * @param {object} backend - The Qdrant backend, initialized
 * @param {string} user - The SillyTavern user's handle
 * @param {string} book - The book's exact name
 * @param {unknown} entries - [{uid, keys: string[], title?: string, description?: string}]
 * @returns {Promise<number>} How many entries were written
 * @throws {RangeError} When the write is malformed; {Error} when Qdrant refuses it
 */
export async function writeLoreKeys(backend, user, book, entries) {
    assertName(user, 'The user');
    assertName(book, 'The book');
    const checked = checkedEntries(entries);
    const keysCollection = keysCollectionOf(backend);
    const writtenAt = new Date().toISOString();
    for (let start = 0; start < checked.length; start += POINTS_PER_WRITE) {
        const points = checked.slice(start, start + POINTS_PER_WRITE).map(({ uid, ...stored }) => ({
            id: keysPointId(user, book, uid),
            vector: {},
            payload: { [USER_FIELD]: user, [BOOK_FIELD]: book, uid, ...stored, written_at: writtenAt },
        }));
        await keysCollection.request('PUT', '/points?wait=true', { points });
    }
    return checked.length;
}

/**
 * The keys of every entry of the named books that has them, and the title and the description stored with each one
 * that has them, for one user.
 * @param {object} backend - The Qdrant backend, initialized
 * @param {string} user - The SillyTavern user's handle
 * @param {unknown} books - The books' exact names
 * @param {{signal?: AbortSignal|null}} [request] - signal: stops the read's requests, as the route's does when the
 *   browser cancels (browser-cancel.js); making the keys collection takes none
 * @returns {Promise<{books: Record<string, Record<string, string[]>>, titles: Record<string, Record<string, string>>,
 *   descriptions: Record<string, Record<string, string>>}>} {book: {uid: keys}}, {book: {uid: title}} and
 *   {book: {uid: description}}, every named book present in each
 * @throws {RangeError} When books is not a list of names; {Error} when Qdrant cannot be read; the signal's reason once
 *   it has fired
 */
export async function readLoreKeys(backend, user, books, { signal = null } = {}) {
    assertName(user, 'The user');
    if (!Array.isArray(books) || books.length > MOST_BOOKS_PER_REQUEST) throw new RangeError('books must be a list of book names.');
    books.forEach(book => assertName(book, 'A book'));
    const byBook = () => Object.fromEntries(books.map(book => [book, {}]));
    const found = { books: byBook(), titles: byBook(), descriptions: byBook() };
    if (!books.length) return found;
    const keysCollection = keysCollectionOf(backend);
    const filter = { must: [{ key: USER_FIELD, match: { value: user } }, { key: BOOK_FIELD, match: { any: books } }] };
    let offset = null;
    do {
        const response = await keysCollection.request('POST', '/points/scroll', {
            filter, limit: POINTS_PER_READ, with_payload: { include: [BOOK_FIELD, 'uid', 'keys', 'title', 'description'] }, with_vector: false,
            ...(offset === null ? {} : { offset }),
        }, { signal });
        for (const point of response?.result?.points ?? []) {
            const { book, uid, keys, title, description } = point.payload ?? {};
            if (!Object.hasOwn(found.books, book) || !Array.isArray(keys)) continue;
            found.books[book][String(uid)] = keys;
            if (typeof title === 'string') found.titles[book][String(uid)] = title;
            if (typeof description === 'string') found.descriptions[book][String(uid)] = description;
        }
        offset = response?.result?.next_page_offset ?? null;
    } while (offset !== null);
    return found;
}

/**
 * How many entries of each of one user's books have keys, an empty list included: Qdrant's facet count of the book
 * field inside the user's tenant (Qdrant 1.12+).
 * @param {object} backend - The Qdrant backend, initialized
 * @param {string} user - The SillyTavern user's handle
 * @returns {Promise<Array<{book: string, entryCount: number}>>} As Qdrant lists them, the most entries first
 * @throws {RangeError} When the user is not a name; {Error} when Qdrant cannot count them, or the answer may be cut
 */
export async function countLoreKeysByBook(backend, user) {
    assertName(user, 'The user');
    const response = await keysCollectionOf(backend).request('POST', '/facet', {
        key: BOOK_FIELD,
        filter: { must: [{ key: USER_FIELD, match: { value: user } }] },
        limit: MOST_BOOKS_COUNTED,
        exact: true,
    });
    const hits = response?.result?.hits ?? [];
    if (hits.length >= MOST_BOOKS_COUNTED) {
        throw new Error(`The user has LoreBase keys in at least ${MOST_BOOKS_COUNTED} books, more than one count lists.`);
    }
    return hits.filter(hit => hit.count > 0).map(hit => ({ book: String(hit.value), entryCount: hit.count }));
}

/**
 * Delete one user's keys: those of some entries of one book, those of the named books' entries, or, with no books
 * named, of every entry in every book (LoreBase's Delete all). Other users' points stay. VectFox's LoreBase deletes
 * the keys of entries a book no longer holds, as SillyTavern gives a new entry the first free uid, a deleted one's.
 * @param {object} backend - The Qdrant backend, initialized
 * @param {string} user - The SillyTavern user's handle
 * @param {unknown} [books] - The books' exact names, 1 to 2,000 of them; left out, every book
 * @param {unknown} [uids] - The uids of the entries whose keys go, 1 to 2,000 of them, with books naming their one
 *   book; left out, every entry of the books named
 * @returns {Promise<number>} How many entries' keys were deleted
 * @throws {RangeError} When the user is not a name, books is given and is not a list of 1 to 2,000 names, or uids is
 *   given and is not a list of 1 to 2,000 uids with books naming one book; {Error} when Qdrant refuses it
 */
export async function deleteLoreKeys(backend, user, books, uids) {
    assertName(user, 'The user');
    if (books !== undefined) {
        if (!Array.isArray(books) || !books.length || books.length > MOST_BOOKS_PER_REQUEST) {
            throw new RangeError(`books must list 1 to ${MOST_BOOKS_PER_REQUEST} book names; leave it out to delete every book's keys.`);
        }
        books.forEach(book => assertName(book, 'A book'));
    }
    if (uids !== undefined) {
        if (books?.length !== 1) throw new RangeError('uids must come with books naming the one book that holds them.');
        if (!Array.isArray(uids) || !uids.length || uids.length > MOST_ENTRIES_PER_WRITE) {
            throw new RangeError(`uids must list 1 to ${MOST_ENTRIES_PER_WRITE} entry uids; leave it out to delete every entry's keys of the book.`);
        }
        uids.forEach(uid => assertName(typeof uid === 'number' ? String(uid) : uid, 'An entry\'s uid'));
    }
    const keysCollection = keysCollectionOf(backend);
    const must = [{ key: USER_FIELD, match: { value: user } }];
    if (books !== undefined) must.push({ key: BOOK_FIELD, match: { any: books } });
    if (uids !== undefined) must.push({ has_id: uids.map(uid => keysPointId(user, books[0], String(uid))) });
    const filter = { must };
    const counted = await keysCollection.request('POST', '/points/count', { filter, exact: true });
    await keysCollection.request('POST', '/points/delete?wait=true', { filter });
    return counted?.result?.count ?? 0;
}
