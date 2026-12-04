import { describe, it, expect } from 'vitest';
import { extractConservationStatus } from '../conservation';

describe('extractConservationStatus classification guards', () => {
  it('rejects NatureServe UI navigation boilerplate and returns null status', () => {
    const res = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Monstera deliciosa | NatureServe Explorer',
            snippet: 'on off State/Provincial Conservation Status. Documented Distribution (No Data Available). Endangered Vulnerable.',
            source: 'NatureServe Explorer',
            link: 'https://explorer.natureserve.org/Taxon/ELEMENT_GLOBAL.2.155839',
          },
        ],
      },
      'monstera deliciosa'
    );
    expect(res.status).toBeNull();
  });

  it('rejects negated and prose single-word status mentions', () => {
    const res = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Monstera deliciosa care guide',
            snippet: 'Monstera deliciosa is not listed as endangered and this species is vulnerable to root rot in wet soil.',
            source: 'Care Blog',
            link: 'https://example.com/monstera',
          },
        ],
      },
      'monstera deliciosa'
    );
    expect(res.status).toBeNull();
  });

  it('extracts explicit IUCN Red List Least Concern classification', () => {
    const res = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Monstera deliciosa — IUCN Red List',
            snippet: 'Monstera deliciosa Red List Category & Criteria: Least Concern.',
            source: 'IUCN Red List',
            link: 'https://www.iucnredlist.org/species/123',
          },
        ],
      },
      'monstera deliciosa'
    );
    expect(res.status).toBe('least concern');
    expect(res.source).toBe('IUCN Red List');
  });

  it('rejects off-species blog posts even if the queried species appears in snippet chrome', () => {
    const res = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Ponytail Palm: The Houseplant That Is Not a Palm',
            snippet: 'In the wild, this species is considered critically endangered on the IUCN Red List. Shop Monstera deliciosa.',
            source: 'Plant Swag Shop',
            link: 'https://www.plantswagshop.com/blogs/theblog/ponytail-palm',
          },
        ],
      },
      'monstera deliciosa'
    );
    expect(res.status).toBeNull();
  });

  it('preserves assessment-specific year (e.g. 2000) and ignores unrelated publication years', () => {
    const res = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Dionaea muscipula (Venus Flytrap)',
            snippet: 'Published May 2024. Dionaea muscipula has most recently been assessed for The IUCN Red List of Threatened Species in 2000. Dionaea muscipula is listed as Vulnerable.',
            source: 'IUCN Red List of Threatened Species',
            link: 'https://www.iucnredlist.org/species/39636/10253384',
          },
        ],
      },
      'dionaea muscipula'
    );
    expect(res.status).toBe('vulnerable');
    expect(res.lastUpdated).toBe('2000');

    const pubDateOnly = extractConservationStatus(
      {
        organic_results: [
          {
            title: 'Taxon example — IUCN Red List',
            snippet: 'Article updated March 2024. Taxon example is assessed as Vulnerable across 1250 hectares.',
            source: 'IUCN Red List',
            link: 'https://www.iucnredlist.org/species/999',
          },
        ],
      },
      'taxon example'
    );
    expect(pubDateOnly.status).toBe('vulnerable');
    expect(pubDateOnly.lastUpdated).toBeNull();
  });
});
