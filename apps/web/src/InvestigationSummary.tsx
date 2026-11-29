import Markdown from "react-markdown";

/** Model output is text: no embedded HTML, remote media, or clickable links. */
export function InvestigationSummary({ text }: { text: string }) {
  return <div className="summary-markdown"><Markdown
    skipHtml
    allowedElements={["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "em", "code", "pre", "blockquote", "hr", "br"]}
    unwrapDisallowed
    components={{
      h1: ({ children }) => <h4>{children}</h4>, h2: ({ children }) => <h4>{children}</h4>,
      h3: ({ children }) => <h4>{children}</h4>, h4: ({ children }) => <h4>{children}</h4>,
      h5: ({ children }) => <h4>{children}</h4>, h6: ({ children }) => <h4>{children}</h4>,
    }}
  >{text}</Markdown></div>;
}
