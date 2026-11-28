// Hardhat configuration for Midnight Drift Club.
// Used to compile the contracts and run the automated tests locally:
//   npx hardhat test       -> runs every test in /test and prints a gas report
//   npx hardhat coverage   -> shows how much of the contract code the tests cover
// Deployment to Sepolia is done through Remix + MetaMask, so no private keys
// or RPC URLs are stored in this project.

require("@nomicfoundation/hardhat-toolbox");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      // Optimizer ON (200 runs): smaller, cheaper contracts. Use the SAME setting in Remix and on Etherscan.
      optimizer: { enabled: true, runs: 200 },
      // OpenZeppelin 5.x uses the MCOPY opcode, which needs the Cancun EVM version.
      // Sepolia supports Cancun. Use the same EVM version in Remix and on Etherscan.
      evmVersion: "cancun",
    },
  },
  gasReporter: {
    enabled: true,
    currency: "USD",
    offline: true,
  },
  mocha: {
    timeout: 120000,
  },
};
