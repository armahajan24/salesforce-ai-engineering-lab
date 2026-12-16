// Repo-level Jest config: framework unit tests for the strict stubs. The LWC variant matrix
// (framework/jest/run-matrix.mjs) builds its own configs per variant.
const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    testMatch: ['<rootDir>/framework/jest-strict-stubs/**/*.test.js'],
    modulePathIgnorePatterns: ['<rootDir>/experiments/runs/']
};
