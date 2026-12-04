/**
 * @file Jest config of the herp-mcp package: ts-jest in ESM mode over src/, with `.js` import suffixes
 * mapped back to the TypeScript sources.
 */
module.exports = {
  extensionsToTreatAsEsm: ['.ts'],
  clearMocks: true,
  testEnvironment: 'node',
  testTimeout: 20000,
  roots: ['<rootDir>/src'],
  testPathIgnorePatterns: ['/node_modules/'],
  testMatch: ['**/?(*.)+(spec|test).[tj]s'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        diagnostics: false,
        useESM: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
