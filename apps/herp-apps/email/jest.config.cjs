/**
 * @file Jest config of the e-mail app: ts-jest in ESM mode over src/, with `.js` import suffixes
 * mapped back to the TypeScript sources; src/widgets/ (browser code, type-checked through
 * tsconfig.widgets.json) is kept out of the test run.
 */
module.exports = {
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  clearMocks: true,
  testEnvironment: 'node',
  testTimeout: 20000,
  roots: ['<rootDir>/src'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/src/widgets/'],
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        diagnostics: false,
        useESM: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
