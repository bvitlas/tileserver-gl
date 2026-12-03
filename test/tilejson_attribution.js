import { fileURLToPath } from 'node:url';
import { expect } from 'chai';
import supertest from 'supertest';

import { serve_data } from '../src/serve_data.js';
import {
  DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
  mergeTilejsonAttribution,
  removeMappinestAttribution,
} from '../src/utils.js';

describe('mergeTilejsonAttribution', function () {
  const originalDefaultAttribution = process.env.DEFAULT_TILEJSON_ATTRIBUTION;

  beforeEach(function () {
    delete process.env.DEFAULT_TILEJSON_ATTRIBUTION;
  });

  afterEach(function () {
    if (originalDefaultAttribution === undefined) {
      delete process.env.DEFAULT_TILEJSON_ATTRIBUTION;
    } else {
      process.env.DEFAULT_TILEJSON_ATTRIBUTION = originalDefaultAttribution;
    }
  });

  it('sets Mappinest attribution when existing attribution is missing', function () {
    expect(mergeTilejsonAttribution(undefined)).to.equal(
      DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
    );
    expect(mergeTilejsonAttribution(null)).to.equal(
      DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
    );
    expect(mergeTilejsonAttribution('   ')).to.equal(
      DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
    );
  });

  it('appends Mappinest attribution to existing attribution', function () {
    expect(mergeTilejsonAttribution('© OpenStreetMap')).to.equal(
      `© OpenStreetMap, ${DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION}`,
    );
  });

  it('does not duplicate existing Mappinest attribution', function () {
    const attribution =
      '© OpenStreetMap, <a href="https://www.mappinest.com" target="_blank">© Mappinest</a>';

    expect(mergeTilejsonAttribution(attribution)).to.equal(attribution);
  });

  it('uses DEFAULT_TILEJSON_ATTRIBUTION from the environment', function () {
    process.env.DEFAULT_TILEJSON_ATTRIBUTION =
      '<a href="https://example.test/terms">Custom attribution</a>';

    expect(mergeTilejsonAttribution('© OpenStreetMap')).to.equal(
      '© OpenStreetMap, <a href="https://example.test/terms">Custom attribution</a>',
    );
  });
});

describe('removeMappinestAttribution', function () {
  it('uses the homepage for the default credit', function () {
    expect(DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION).to.contain(
      'href="https://www.mappinest.com"',
    );
  });

  const removals = [
    ['default link', DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION, ''],
    ['plain credit', '© Mappinest', ''],
    [
      'first credit',
      'Mappinest | © OpenStreetMap | © Acme',
      '© OpenStreetMap | © Acme',
    ],
    [
      'middle credit',
      '© OpenStreetMap, © Mappinest, © Acme',
      '© OpenStreetMap, © Acme',
    ],
    ['last credit', '© OpenStreetMap · Mappinest.com', '© OpenStreetMap'],
    ['repeated credits', 'Mappinest | © Mappinest, Mappinest.com', ''],
    [
      'single-quoted link',
      "<a href='https://mappinest.com/hosting'>Mappinest</a> | © Acme",
      '© Acme',
    ],
    [
      'unquoted link',
      '© Acme | <a href=https://www.mappinest.com>Mappinest</a>',
      '© Acme',
    ],
    [
      'uppercase URL',
      '<a HREF="HTTPS://WWW.MAPPINEST.COM/hosting?ref=map">© Mappinest</a>',
      '',
    ],
    ['protocol-relative link', '<a href="//mappinest.com">Mappinest</a>', ''],
    [
      'external copyright',
      '© Acme | © <a href="https://mappinest.com">Mappinest</a> | © OpenStreetMap',
      '© Acme | © OpenStreetMap',
    ],
    [
      'nested label',
      '<a href="https://mappinest.com"><span>&copy;&nbsp;Mappinest</span></a>',
      '',
    ],
    ['numeric entity', '&#169; Mappinest | © Acme', '© Acme'],
    ['hex entity', '<a href="https://mappinest.com">&#xA9; Mappinest</a>', ''],
    [
      'other link unchanged',
      '<a href="https://example.test/data?a=1,,2" title="A | B">© Acme</a>, ' +
        DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
      '<a href="https://example.test/data?a=1,,2" title="A | B">© Acme</a>',
    ],
  ];

  for (const [name, attribution, expected] of removals) {
    it('removes recognized branding (' + name + ')', function () {
      expect(removeMappinestAttribution(attribution)).to.equal(expected);
    });
  }

  const preserved = [
    '© OpenStreetMap | © Acme',
    '© Mappinest City Council',
    '<a href="https://notmappinest.com">Mappinest</a>',
    '<a href="https://mappinest.com.example.test">Mappinest</a>',
    '<a href="https://mappinest.com@example.test">Mappinest</a>',
    '<a href="https://example.test/?source=mappinest.com">Mappinest</a>',
    '<a data-href="https://mappinest.com" href="https://example.test">Mappinest</a>',
    '<a title="href=\'https://mappinest.com\'" href="https://example.test">Mappinest</a>',
    '<a href="https://mappinest.com" href="https://example.test">Mappinest</a>',
    '<a href="https://mappinest.com">© Mappinest | © OpenStreetMap</a>',
    '<span title="Acme | Mappinest | Other">© Acme</span>',
    '<!-- Mappinest | Acme --><a href="https://example.test">Mappinest</a>',
  ];

  for (const attribution of preserved) {
    it(
      'preserves unrelated or ambiguous source HTML (' + attribution + ')',
      function () {
        expect(removeMappinestAttribution(attribution)).to.equal(attribution);
      },
    );
  }

  it('returns an empty string for missing or non-text attribution', function () {
    expect(removeMappinestAttribution(undefined)).to.equal('');
    expect(removeMappinestAttribution(null)).to.equal('');
    expect(removeMappinestAttribution(123)).to.equal('');
  });
});

describe('TileJSON attribution parameter', function () {
  const originalDefaultAttribution = process.env.DEFAULT_TILEJSON_ATTRIBUTION;
  const sourceAttribution =
    '© OpenStreetMap, <a href="https://example.test/data">Example data</a>';
  let repo;
  let request;

  /**
   * Loads real MBTiles metadata through the production tileset registration path.
   * @param {unknown} attribution Original source attribution.
   * @param {string} [id] Tileset ID.
   * @param {string} [file] Local MBTiles fixture.
   * @returns {Promise<void>} Resolves after registration.
   */
  async function addTileset(
    attribution,
    id = 'test',
    file = 'zurich_switzerland.mbtiles',
  ) {
    await serve_data.add(
      {
        paths: {
          mbtiles: fileURLToPath(new URL('../test_data/', import.meta.url)),
        },
      },
      repo,
      { mbtiles: file, tilejson: { attribution } },
      id,
      {},
    );
  }

  beforeEach(async function () {
    delete process.env.DEFAULT_TILEJSON_ATTRIBUTION;
    repo = {};
    await addTileset(sourceAttribution);
    request = supertest(
      serve_data.init({}, repo, { allowedHosts: ['tiles.example.test'] }),
    );
  });

  afterEach(async function () {
    if (originalDefaultAttribution === undefined) {
      delete process.env.DEFAULT_TILEJSON_ATTRIBUTION;
    } else {
      process.env.DEFAULT_TILEJSON_ATTRIBUTION = originalDefaultAttribution;
    }
    await serve_data.clear(repo);
  });

  it('keeps the existing default response when attribution is omitted or true', async function () {
    const implicit = await request
      .get('/test.json?key=test-key')
      .set('Host', 'tiles.example.test')
      .expect(200);
    const explicit = await request
      .get('/test.json?key=test-key&attribution=true')
      .set('Host', 'tiles.example.test')
      .expect(200);

    expect(implicit.body.attribution).to.equal(
      `${sourceAttribution}, ${DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION}`,
    );
    expect(explicit.body).to.deep.equal(implicit.body);
    expect(implicit.body).not.to.have.property('sourceAttribution');
  });

  it('removes only the added platform credit and retains the source credits', async function () {
    const response = await request
      .get('/test.json?attribution=false')
      .expect(200);

    expect(response.body.attribution).to.equal(sourceAttribution);
    expect(response.body.vector_layers).to.be.a('array');
    expect(response.body.vector_layers.length).to.be.greaterThan(0);
    expect(response.body.bounds).to.deep.equal(repo.test.tileJSON.bounds);
    expect(response.body).not.to.have.property('sourceAttribution');
  });

  for (const attribution of [undefined, null, '', '   ', 123]) {
    it(`returns an empty credit for an unattributed source (${String(attribution)})`, async function () {
      await addTileset(attribution, 'unattributed');

      const response = await request
        .get('/unattributed.json?attribution=false')
        .expect(200);

      expect(response.body.attribution).to.equal('');
      expect(repo.unattributed.tileJSON.attribution).to.equal(
        DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION,
      );
    });
  }

  it('removes embedded Mappinest credits while retaining other sources and defaults', async function () {
    const embeddedAttribution = `© OpenStreetMap, ${DEFAULT_MAPPINEST_TILEJSON_ATTRIBUTION}`;
    await addTileset(embeddedAttribution, 'embedded');

    const response = await request
      .get('/embedded.json?attribution=false')
      .expect(200);

    expect(response.body.attribution).to.equal('© OpenStreetMap');
    const defaultResponse = await request.get('/embedded.json').expect(200);
    expect(defaultResponse.body.attribution).to.equal(embeddedAttribution);
    expect(repo.embedded.tileJSON.attribution).to.equal(embeddedAttribution);
  });

  it('also preserves raster source attribution', async function () {
    await addTileset(sourceAttribution, 'raster', 'terrain.mbtiles');

    const response = await request
      .get('/raster.json?attribution=false')
      .expect(200);

    expect(response.body.format).not.to.equal('pbf');
    expect(response.body.attribution).to.equal(sourceAttribution);
  });

  it('does not forward attribution into tile URLs or mix API keys', async function () {
    for (const key of ['first-test-key', 'second-test-key']) {
      const response = await request
        .get(`/test.json?key=${key}&attribution=false`)
        .set('Host', 'tiles.example.test')
        .expect(200);

      expect(response.body.tiles).to.be.an('array');
      expect(response.body.tiles.length).to.be.greaterThan(0);
      for (const url of response.body.tiles) {
        const params = new URL(url).searchParams;
        expect(params.get('key')).to.equal(key);
        expect(params.has('attribution')).to.equal(false);
      }
    }
  });

  it('keeps shared metadata unchanged across alternating requests', async function () {
    const originalMetadata = JSON.stringify(repo.test.tileJSON);

    for (const value of ['false', 'true', 'false', 'true']) {
      const response = await request
        .get(`/test.json?attribution=${value}`)
        .expect(200);

      expect(response.body.attribution).to.equal(
        value === 'false' ? sourceAttribution : repo.test.tileJSON.attribution,
      );
      expect(JSON.stringify(repo.test.tileJSON)).to.equal(originalMetadata);
    }
  });

  it('keeps the existing missing-tileset response', async function () {
    await request.get('/missing.json?attribution=false').expect(404);
  });

  for (const query of [
    'attribution=',
    'attribution',
    'attribution=0',
    'attribution=1',
    'attribution=False',
    'attribution=TRUE',
    'attribution=invalid',
    'attribution=false&attribution=true',
    'attribution=false&attribution=false',
    'attribution=true&attribution=true',
  ]) {
    it(`rejects invalid or repeated attribution (${query})`, async function () {
      const originalMetadata = JSON.stringify(repo.test.tileJSON);
      const response = await request.get(`/test.json?${query}`).expect(400);

      expect(response.body.error.code).to.equal('INVALID_REQUEST');
      expect(JSON.stringify(repo.test.tileJSON)).to.equal(originalMetadata);
    });
  }
});
