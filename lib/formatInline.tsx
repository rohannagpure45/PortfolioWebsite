import { ReactNode } from "react";

// Inline formatting for blog post text: **bold** and [label](https://url) links.
// Only http(s) targets become links; anything else stays as plain text.
const TOKEN = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/;
const LINK = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/;

export function formatInline(text: string): ReactNode[] {
    return text.split(TOKEN).map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={i} className="text-[#faf9f5]">{part.slice(2, -2)}</strong>;
        }
        const link = part.match(LINK);
        if (link) {
            return (
                <a
                    key={i}
                    href={link[2]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#d97757] underline underline-offset-2 hover:text-[#faf9f5]"
                >
                    {link[1]}
                </a>
            );
        }
        return part;
    });
}
