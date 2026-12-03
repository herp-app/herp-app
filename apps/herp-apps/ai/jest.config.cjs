/**
 * @file Jest config of the AI app: ts-jest in ESM mode over src/, with `.js` import suffixes
 * mapped back to the TypeScript sources. Component specs (`.spec.tsx`) of the palette panel run in
 * jsdom (named in their docblock); CSS Modules become a stub that gives each class its own name.
 */
module.exports = {
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  clearMocks: true,
  testEnvironment: 'node',
  testTimeout: 20000,
  roots: ['<rootDir>/src'],
  testPathIgnorePatterns: ['/node_modules/'],
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  moduleNameMapper: {
    '\\.module\\.css$': '<rootDir>/jest.cssStub.cjs',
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
