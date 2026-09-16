module.exports = {
  extensionsToTreatAsEsm: ['.ts'],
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
    '^.+\\.ts?$': [
      'ts-jest',
      {
        diagnostics: false,
        useESM: true,
        tsconfig: 'tsconfig.jest.json',
      },
    ],
  },
};
