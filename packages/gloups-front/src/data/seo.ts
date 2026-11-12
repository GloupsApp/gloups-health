import { productChapters, questions } from "./landing";
import { links } from "./links";
import { absoluteUrl, site } from "./site";

const ids = {
  app: `${site.url}#app`,
  organization: `${site.url}#organization`,
  page: `${site.url}#webpage`,
  website: `${site.url}#website`,
};

// Only state what's true today: Gloups has no store listing, price, or ratings
// yet, so the app node leaves out offers and aggregateRating.
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@id": ids.organization,
      "@type": "Organization",
      email: site.email,
      logo: absoluteUrl("/media/social-card.png"),
      name: site.name,
      url: site.url,
    },
    {
      "@id": ids.website,
      "@type": "WebSite",
      description: site.shareDescription,
      inLanguage: "en",
      name: site.name,
      publisher: { "@id": ids.organization },
      url: site.url,
    },
    {
      "@id": ids.app,
      "@type": "MobileApplication",
      applicationCategory: "HealthApplication",
      description: site.summary,
      featureList: productChapters.map((chapter) => chapter.summary),
      image: absoluteUrl(site.shareImage.path),
      name: site.name,
      operatingSystem: "iOS",
      publisher: { "@id": ids.organization },
      screenshot: productChapters.map((chapter) =>
        absoluteUrl(`/media/${chapter.image}`)
      ),
      url: site.url,
    },
    {
      "@id": ids.page,
      "@type": ["WebPage", "FAQPage"],
      about: { "@id": ids.app },
      dateModified: site.updated,
      description: site.description,
      inLanguage: "en",
      isPartOf: { "@id": ids.website },
      mainEntity: questions.map(({ answer, question }) => ({
        "@type": "Question",
        acceptedAnswer: { "@type": "Answer", text: answer },
        name: question,
      })),
      name: site.title,
      primaryImageOfPage: absoluteUrl(site.shareImage.path),
      url: site.url,
    },
  ],
};

// Escaped so copy can never close the surrounding script element.
export const structuredDataJson = JSON.stringify(structuredData).replaceAll(
  "<",
  "\\u003c"
);

const llmsHeader = `# ${site.name}

> ${site.summary} It's still in development.`;

const llmsLinks = `## Links

- [Website](${site.url}): What Gloups does and how to get early access.
- [Privacy Policy](${absoluteUrl("/privacy")}): Data collected, providers, retention, and rights.
- [Terms of Use](${absoluteUrl("/terms")}): The subscription, your content, and how to leave.
- [Support](${absoluteUrl("/support")}): Contact and common questions.
- [Delete your account](${absoluteUrl("/delete-account")}): How to erase an account and what is kept.
- [Roadmap](${links.roadmap}): Public roadmap, requests, and votes.
- [Contact](mailto:${site.email}): Questions about Gloups.`;

export const llmsText = `${llmsHeader}

${llmsLinks}

## Optional

- [Full text](${absoluteUrl("/llms-full.txt")}): Features and every FAQ answer in one file.
`;

export const llmsFullText = `${llmsHeader}

## Features

${productChapters
  .map(
    (chapter) =>
      `### ${chapter.title}\n\n${chapter.summary} ${chapter.description}`
  )
  .join("\n\n")}

## FAQ

${questions.map(({ answer, question }) => `### ${question}\n\n${answer}`).join("\n\n")}

${llmsLinks}
`;
