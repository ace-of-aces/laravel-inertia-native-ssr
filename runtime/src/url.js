// The web's `URL`, over the `url` crate's parser: core-js's takes about 12 µs to parse a URL, and Inertia parses one for
// each of a page's links. `URLSearchParams` stays core-js's, and `searchParams` keeps the URL up to date.

import { showAs } from './inspect.js';
import { native as natives } from './native.js';

const native = natives.url;

const SearchParams = globalThis.URLSearchParams;
const replace = Symbol('replace');

const [HREF, ORIGIN, PROTOCOL, USERNAME, PASSWORD, HOST, HOSTNAME, PORT, PATHNAME, SEARCH, HASH] = [...Array(11).keys()];

class URL {
    #parts;
    #searchParams = null;

    constructor(url, base = undefined) {
        this.#parts = parse(url, base);
    }

    static canParse(url, base = undefined) {
        return native.parse(String(url), base === undefined ? undefined : String(base)) !== null;
    }

    static parse(url, base = undefined) {
        try {
            return new URL(url, base);
        } catch {
            return null;
        }
    }

    get href() {
        return this.#parts[HREF];
    }

    set href(value) {
        this.#update(parse(value));
    }

    get origin() {
        return this.#parts[ORIGIN];
    }

    get protocol() {
        return this.#parts[PROTOCOL];
    }

    set protocol(value) {
        this.#set('protocol', value);
    }

    get username() {
        return this.#parts[USERNAME];
    }

    set username(value) {
        this.#set('username', value);
    }

    get password() {
        return this.#parts[PASSWORD];
    }

    set password(value) {
        this.#set('password', value);
    }

    get host() {
        return this.#parts[HOST];
    }

    set host(value) {
        this.#set('host', value);
    }

    get hostname() {
        return this.#parts[HOSTNAME];
    }

    set hostname(value) {
        this.#set('hostname', value);
    }

    get port() {
        return this.#parts[PORT];
    }

    set port(value) {
        this.#set('port', value);
    }

    get pathname() {
        return this.#parts[PATHNAME];
    }

    set pathname(value) {
        this.#set('pathname', value);
    }

    get search() {
        return this.#parts[SEARCH];
    }

    set search(value) {
        this.#set('search', value);
    }

    get searchParams() {
        return (this.#searchParams ??= new LinkedSearchParams(this.search, (search) => this.#set('search', search)));
    }

    get hash() {
        return this.#parts[HASH];
    }

    set hash(value) {
        this.#set('hash', value);
    }

    toString() {
        return this.href;
    }

    toJSON() {
        return this.href;
    }

    #set(part, value) {
        this.#update(native.set(this.href, part, String(value)));
    }

    #update(parts) {
        const search = this.search;
        this.#parts = parts;

        if (this.#searchParams && this.search !== search) {
            this.#searchParams[replace](this.search);
        }
    }
}

Object.defineProperty(URL.prototype, Symbol.toStringTag, { value: 'URL', configurable: true });

function parse(url, base) {
    const parts = native.parse(String(url), base === undefined ? undefined : String(base));

    if (parts === null) {
        throw new TypeError(`Invalid URL: ${url}`);
    }

    return parts;
}

/** A URL's `searchParams`, which change its `search` when they change, and the other way around. */
class LinkedSearchParams extends SearchParams {
    #update;

    constructor(search, update) {
        super(search);
        this.#update = update;
    }

    append(name, value) {
        super.append(name, value);
        this.#changed();
    }

    delete(...args) {
        super.delete(...args);
        this.#changed();
    }

    set(name, value) {
        super.set(name, value);
        this.#changed();
    }

    sort() {
        super.sort();
        this.#changed();
    }

    [replace](search) {
        for (const name of new Set(super.keys())) {
            super.delete(name);
        }

        for (const [name, value] of new SearchParams(search)) {
            super.append(name, value);
        }
    }

    #changed() {
        this.#update(this.toString());
    }
}

// Bundling renames the class, as it has a global's name...
Object.defineProperty(URL, 'name', { value: 'URL', configurable: true });
showAs(URL, (url) => ({
    href: url.href,
    origin: url.origin,
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    searchParams: url.searchParams,
    hash: url.hash,
}));

globalThis.URL = URL;
