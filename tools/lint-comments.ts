import ts from "typescript";

export interface LintCommentSuppression {
  readonly line: number;
  readonly column: number;
  readonly directive: string;
}

const suppressionDirective =
  /^(?:oxlint|eslint)-disable(?:-next-line|-line)?(?=\s|$)/u;

export const findLintCommentSuppressions = (
  file: string,
  text: string
): readonly LintCommentSuppression[] => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const seen = new Set<number>();
  const suppressions: LintCommentSuppression[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) || ts.isJSDoc(node)) {
      return;
    }

    const children = node.getChildren(source);

    if (children.length > 0) {
      for (const child of children) {
        visit(child);
      }

      return;
    }

    // The parser establishes token boundaries, including regex literals and
    // template segments. Inspect only trivia before each token; JSX text is
    // content, so its apparent comment markers must never become directives.
    const start = node.getStart(source);

    const comments = [
      ...(ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []),
      ...(ts.getTrailingCommentRanges(text, node.getFullStart()) ?? []),
    ];

    for (const comment of comments) {
      if (comment.end > start || seen.has(comment.pos)) {
        continue;
      }

      seen.add(comment.pos);

      const end =
        comment.kind === ts.SyntaxKind.MultiLineCommentTrivia
          ? comment.end - 2
          : comment.end;

      const body = text.slice(comment.pos + 2, end).trimStart();
      const directive = suppressionDirective.exec(body)?.[0];

      if (!directive) {
        continue;
      }

      const location = source.getLineAndCharacterOfPosition(comment.pos);

      suppressions.push({
        column: location.character + 1,
        directive,
        line: location.line + 1,
      });
    }
  };

  visit(source);

  return suppressions.toSorted(
    (left, right) => left.line - right.line || left.column - right.column
  );
};
