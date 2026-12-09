// Markdown to HTML in the component, with highlighted code and anchored headings, like a blog or docs page does.

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import php from 'highlight.js/lib/languages/php';
import rust from 'highlight.js/lib/languages/rust';
import typescript from 'highlight.js/lib/languages/typescript';
import { Marked, type Tokens } from 'marked';

import { slugify } from '@/lib/format';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('php', php);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('ts', typescript);

const marked = new Marked({
    gfm: true,
    renderer: {
        heading({ tokens, depth }: Tokens.Heading) {
            const text = this.parser.parseInline(tokens);

            return `<h${depth} id="${slugify(text)}">${text}</h${depth}>\n`;
        },
        code({ text, lang }: Tokens.Code) {
            const language = lang && hljs.getLanguage(lang) ? lang : null;
            const html = language ? hljs.highlight(text, { language }).value : hljs.highlightAuto(text).value;

            return `<pre class="hljs"><code class="language-${language ?? 'auto'}">${html}</code></pre>\n`;
        },
    },
});

export interface Heading {
    id: string;
    text: string;
    depth: number;
}

export function renderMarkdown(source: string): { html: string; headings: Heading[]; words: number } {
    const tokens = marked.lexer(source);
    const headings = tokens
        .filter((token): token is Tokens.Heading => token.type === 'heading' && token.depth <= 3)
        .map((token) => ({ id: slugify(token.text), text: token.text, depth: token.depth }));

    return {
        html: marked.parser(tokens),
        headings,
        words: source.split(/\s+/).filter(Boolean).length,
    };
}
