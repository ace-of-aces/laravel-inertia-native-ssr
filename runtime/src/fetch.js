// `Request` and `Response`, without `fetch()`: pages can make and read them, such as in libraries that build requests,
// but not send them. Their bodies are in memory, without `body` streams. URLs have to be absolute, as in Node, unless
// there's a `location` to resolve them against, which there isn't unless the page defines one.

import { Body, extractBody, mixBody } from './body.js';
import { AbortSignal, signals } from './dom.js';
import { Headers, fill, freeze, isFrozen } from './headers.js';
import { showAs } from './inspect.js';
import { byteString, defineGlobal, dictionary, enumValue, required, string, tag, usvString } from './idl.js';

const URLClass = globalThis.URL;

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const NORMALIZED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT']);
const FORBIDDEN_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK']);
const CORS_SAFELISTED_METHODS = new Set(['GET', 'HEAD', 'POST']);
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const REASON_PHRASE = /^[\t\x20-\x7e\x80-\xff]*$/;

const ENUMS = {
    cache: ['default', 'no-store', 'reload', 'no-cache', 'force-cache', 'only-if-cached'],
    credentials: ['omit', 'same-origin', 'include'],
    duplex: ['half'],
    mode: ['same-origin', 'no-cors', 'cors', 'navigate'],
    priority: ['high', 'low', 'auto'],
    redirect: ['follow', 'error', 'manual'],
    referrerPolicy: [
        '',
        'no-referrer',
        'no-referrer-when-downgrade',
        'same-origin',
        'origin',
        'strict-origin',
        'origin-when-cross-origin',
        'strict-origin-when-cross-origin',
        'unsafe-url',
    ],
};

/** The bodies of requests and responses: `null` for those without one. */
const requestBodies = new WeakMap();
const responseBodies = new WeakMap();

/** A URL, absolute or relative to the page's `location`, if it has one. */
function parseUrl(input, what) {
    const location = globalThis.location;
    const base = location === undefined || location === null ? undefined : `${location.href ?? location}`;

    try {
        return new URLClass(input, base);
    } catch {
        const hint = base === undefined ? ', and relative URLs have nothing to be relative to on the server' : '';

        throw new TypeError(`${what} "${input}" isn't a valid URL${hint}.`);
    }
}

/** A `RequestInit`, its members read and converted in order, as Web IDL does: `undefined` for those not given. */
function requestInit(init) {
    const options = dictionary(init, "The request's options");
    const result = {};

    for (const member of [
        'body',
        'cache',
        'credentials',
        'duplex',
        'headers',
        'integrity',
        'keepalive',
        'method',
        'mode',
        'priority',
        'redirect',
        'referrer',
        'referrerPolicy',
        'signal',
        'window',
    ]) {
        const value = member === 'body' && init instanceof Request ? takeBody(init) : options[member];

        if (value === undefined) {
            result[member] = undefined;
        } else if (member in ENUMS) {
            result[member] = enumValue(value, ENUMS[member], member);
        } else if (member === 'integrity') {
            result[member] = string(value);
        } else if (member === 'keepalive') {
            result[member] = Boolean(value);
        } else if (member === 'method') {
            result[member] = byteString(value);
        } else if (member === 'referrer') {
            result[member] = usvString(value);
        } else if (member === 'signal') {
            if (value !== null && !(value instanceof AbortSignal)) {
                throw new TypeError("The request's signal has to be an AbortSignal.");
            }

            result[member] = value;
        } else {
            result[member] = value;
        }
    }

    return result;
}

/**
 * The body of a request that's another's options, which browsers read as a `body` stream, and that the request takes,
 * so that the other one can't read it anymore. There's no `body` here, so it's taken from the request itself.
 */
function takeBody(request) {
    const body = requestBodies.get(request);

    if (!body) {
        return undefined;
    }

    if (body.used) {
        throw new TypeError("The other request's body has already been read, so this one can't take it.");
    }

    body.used = true;

    return body.bytes;
}

/** A signal that aborts when another one does, or never. */
function following(signal) {
    return signal === null ? signals.create() : AbortSignal.any([signal]);
}

export class Request {
    #method = 'GET';
    #url;
    #headers;
    #signal;
    #referrer = 'client';
    #referrerPolicy = '';
    #mode = 'cors';
    #credentials = 'same-origin';
    #cache = 'default';
    #redirect = 'follow';
    #integrity = '';
    #keepalive = false;
    #reloadNavigation = false;
    #historyNavigation = false;

    constructor(input, init = undefined) {
        required(arguments.length, 1, 'Request');

        const source = input instanceof Request ? input : null;
        const url = source === null ? parseUrl(usvString(input), "The request's URL") : null;
        const options = requestInit(init);
        let signal = null;

        if (source !== null) {
            this.#method = source.#method;
            this.#url = source.#url;
            this.#referrer = source.#referrer;
            this.#referrerPolicy = source.#referrerPolicy;
            this.#mode = source.#mode;
            this.#credentials = source.#credentials;
            this.#cache = source.#cache;
            this.#redirect = source.#redirect;
            this.#integrity = source.#integrity;
            this.#keepalive = source.#keepalive;
            this.#reloadNavigation = source.#reloadNavigation;
            this.#historyNavigation = source.#historyNavigation;
            signal = source.#signal;
        } else {
            if (url.username !== '' || url.password !== '') {
                throw new TypeError(`The request's URL "${url.href}" can't have credentials.`);
            }

            this.#url = url.href;
        }

        if (options.window !== undefined && options.window !== null) {
            throw new TypeError("A request's window can only be null.");
        }

        if (Object.values(options).some((value) => value !== undefined)) {
            if (this.#mode === 'navigate') {
                this.#mode = 'same-origin';
            }

            this.#reloadNavigation = false;
            this.#historyNavigation = false;
            this.#referrer = 'client';
            this.#referrerPolicy = '';
        }

        if (options.referrer !== undefined) {
            if (options.referrer === '') {
                this.#referrer = 'no-referrer';
            } else {
                const referrer = parseUrl(options.referrer, "The request's referrer");
                const location = globalThis.location;
                const crossOrigin =
                    location !== undefined && location !== null && referrer.origin !== new URLClass(location).origin;

                this.#referrer = referrer.href === 'about:client' || crossOrigin ? 'client' : referrer.href;
            }
        }

        if (options.referrerPolicy !== undefined) {
            this.#referrerPolicy = options.referrerPolicy;
        }

        if (options.mode === 'navigate') {
            throw new TypeError('A request can\'t be made with the mode "navigate".');
        }

        const mode = options.mode ?? (source === null ? 'cors' : null);

        if (mode !== null) {
            this.#mode = mode;
        }

        this.#credentials = options.credentials ?? this.#credentials;
        this.#cache = options.cache ?? this.#cache;

        if (this.#cache === 'only-if-cached' && this.#mode !== 'same-origin') {
            throw new TypeError('A request can only use the cache "only-if-cached" with the mode "same-origin".');
        }

        this.#redirect = options.redirect ?? this.#redirect;
        this.#integrity = options.integrity ?? this.#integrity;
        this.#keepalive = options.keepalive ?? this.#keepalive;

        if (options.method !== undefined) {
            const method = options.method;

            if (!TOKEN.test(method)) {
                throw new TypeError(`"${method}" isn't a valid HTTP method.`);
            }

            if (FORBIDDEN_METHODS.has(method.toUpperCase())) {
                throw new TypeError(`Requests can't be made with the method ${method}.`);
            }

            this.#method = NORMALIZED_METHODS.has(method.toUpperCase()) ? method.toUpperCase() : method;
        }

        if (options.signal !== undefined) {
            signal = options.signal;
        }

        this.#signal = following(signal);
        this.#headers = new Headers();

        if (this.#mode === 'no-cors' && !CORS_SAFELISTED_METHODS.has(this.#method)) {
            throw new TypeError(`A no-cors request can't use the method ${this.#method}.`);
        }

        fill(this.#headers, options.headers !== undefined ? options.headers : (source?.#headers ?? []));

        const inputBody = source === null ? null : requestBodies.get(source);
        const hasInitBody = options.body !== undefined && options.body !== null;

        if ((hasInitBody || inputBody !== null) && (this.#method === 'GET' || this.#method === 'HEAD')) {
            throw new TypeError(`A ${this.#method} request can't have a body.`);
        }

        let body = null;

        if (hasInitBody) {
            const [initBody, type] = extractBody(options.body);
            body = initBody;

            if (type !== null && !this.#headers.has('Content-Type')) {
                this.#headers.append('Content-Type', type);
            }
        } else if (inputBody !== null) {
            if (inputBody.used) {
                throw new TypeError("The request's body has already been read, so it can't make another request.");
            }

            // The new request takes the body, which the old one can't read anymore...
            inputBody.used = true;
            body = new Body(inputBody.bytes);
        }

        requestBodies.set(this, body);
    }

    get method() {
        return this.#method;
    }

    get url() {
        return this.#url;
    }

    get headers() {
        return this.#headers;
    }

    get destination() {
        return '';
    }

    get referrer() {
        if (this.#referrer === 'no-referrer') {
            return '';
        }

        return this.#referrer === 'client' ? 'about:client' : this.#referrer;
    }

    get referrerPolicy() {
        return this.#referrerPolicy;
    }

    get mode() {
        return this.#mode;
    }

    get credentials() {
        return this.#credentials;
    }

    get cache() {
        return this.#cache;
    }

    get redirect() {
        return this.#redirect;
    }

    get integrity() {
        return this.#integrity;
    }

    get keepalive() {
        return this.#keepalive;
    }

    get isReloadNavigation() {
        return this.#reloadNavigation;
    }

    get isHistoryNavigation() {
        return this.#historyNavigation;
    }

    get signal() {
        return this.#signal;
    }

    get duplex() {
        return 'half';
    }

    clone() {
        const body = requestBodies.get(this);

        if (body?.used) {
            throw new TypeError("The request's body has already been read, so it can't be cloned.");
        }

        const clone = new Request(this, { signal: null });
        clone.#signal = following(this.#signal);
        clone.#referrer = this.#referrer;
        clone.#referrerPolicy = this.#referrerPolicy;
        clone.#mode = this.#mode;
        clone.#reloadNavigation = this.#reloadNavigation;
        clone.#historyNavigation = this.#historyNavigation;

        if (body) {
            // Making the clone took the body, which both have now...
            body.used = false;
            requestBodies.set(clone, new Body(body.bytes));
        }

        return clone;
    }

    static {
        mixBody(Request, requestBodies, (request) => request.#headers);
    }
}

tag(Request, 'Request');
showAs(Request, (request) => ({
    method: request.method,
    url: request.url,
    headers: request.headers,
    destination: request.destination,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    mode: request.mode,
    credentials: request.credentials,
    cache: request.cache,
    redirect: request.redirect,
    integrity: request.integrity,
    keepalive: request.keepalive,
    isReloadNavigation: request.isReloadNavigation,
    isHistoryNavigation: request.isHistoryNavigation,
    signal: request.signal,
}));

export class Response {
    #type = 'default';
    #status = 200;
    #statusText = '';
    #headers = new Headers();
    #url = '';

    constructor(body = null, init = undefined) {
        const options = dictionary(init, "The response's options");
        const headers = options.headers;
        const status = options.status === undefined ? 200 : unsignedShort(options.status);
        const statusText = options.statusText === undefined ? '' : byteString(options.statusText);

        this.#initialize({ headers, status, statusText }, body === null ? null : extractBody(body));
    }

    #initialize({ headers, status, statusText }, body) {
        if (status < 200 || status > 599) {
            throw new RangeError(`A response's status has to be from 200 to 599, not ${status}.`);
        }

        if (!REASON_PHRASE.test(statusText)) {
            throw new TypeError(`"${statusText}" isn't a valid status text.`);
        }

        this.#status = status;
        this.#statusText = statusText;

        if (headers !== undefined) {
            fill(this.#headers, headers);
        }

        if (body !== null) {
            if (NULL_BODY_STATUSES.has(status)) {
                throw new TypeError(`A response with the status ${status} can't have a body.`);
            }

            const [, type] = body;

            if (type !== null && !this.#headers.has('Content-Type')) {
                this.#headers.append('Content-Type', type);
            }
        }

        responseBodies.set(this, body === null ? null : body[0]);
    }

    static error() {
        const response = new Response();
        response.#type = 'error';
        response.#status = 0;
        freeze(response.#headers);

        return response;
    }

    static redirect(url, status = 302) {
        required(arguments.length, 1, 'redirect');

        const location = parseUrl(usvString(url), 'The redirect').href;
        const code = unsignedShort(status);

        if (!REDIRECT_STATUSES.has(code)) {
            throw new RangeError(`A redirect's status has to be 301, 302, 303, 307 or 308, not ${code}.`);
        }

        const response = new Response();
        response.#status = code;
        response.#headers.set('Location', location);
        freeze(response.#headers);

        return response;
    }

    static json(data, init = undefined) {
        required(arguments.length, 1, 'json');

        const options = dictionary(init, "The response's options");
        const json = JSON.stringify(data);

        if (json === undefined) {
            throw new TypeError(`${typeof data === 'function' ? 'A function' : String(data)} can't be turned into JSON.`);
        }

        const response = new Response();
        const [body] = extractBody(json);

        response.#initialize(
            {
                headers: options.headers,
                status: options.status === undefined ? 200 : unsignedShort(options.status),
                statusText: options.statusText === undefined ? '' : byteString(options.statusText),
            },
            [body, 'application/json'],
        );

        return response;
    }

    get type() {
        return this.#type;
    }

    get url() {
        return this.#url;
    }

    get redirected() {
        return false;
    }

    get status() {
        return this.#status;
    }

    get ok() {
        return this.#status >= 200 && this.#status <= 299;
    }

    get statusText() {
        return this.#statusText;
    }

    get headers() {
        return this.#headers;
    }

    clone() {
        const body = responseBodies.get(this);

        if (body?.used) {
            throw new TypeError("The response's body has already been read, so it can't be cloned.");
        }

        const clone = new Response();
        clone.#type = this.#type;
        clone.#status = this.#status;
        clone.#statusText = this.#statusText;
        clone.#url = this.#url;
        fill(clone.#headers, this.#headers);

        if (isFrozen(this.#headers)) {
            freeze(clone.#headers);
        }

        responseBodies.set(clone, body ? new Body(body.bytes) : null);

        return clone;
    }

    static {
        mixBody(Response, responseBodies, (response) => response.#headers);
    }
}

tag(Response, 'Response');
showAs(Response, (response) => ({
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    bodyUsed: response.bodyUsed,
    ok: response.ok,
    redirected: response.redirected,
    type: response.type,
    url: response.url,
}));

/** An `unsigned short`, as Web IDL converts numbers to one. */
function unsignedShort(value) {
    const number = Number(value);

    if (!Number.isFinite(number)) {
        return 0;
    }

    return ((Math.trunc(number) % 65536) + 65536) % 65536;
}

defineGlobal('Request', Request);
defineGlobal('Response', Response);
