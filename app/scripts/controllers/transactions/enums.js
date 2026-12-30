const TRANSACTION_TYPE_CANCEL = 'cancel';
const TRANSACTION_TYPE_RETRY = 'retry';
const TRANSACTION_TYPE_STANDARD = 'standard';

const TRANSACTION_STATUS_UNAPPROVED = 'unapproved';
const TRANSACTION_STATUS_APPROVED = 'approved';
const TRANSACTION_STATUS_SIGNED = 'signed';
const TRANSACTION_STATUS_CONFIRMED = 'confirmed';

// The token methods a transaction's category can name, in lower case.
const TOKEN_METHOD_TRANSFER = 'transfer';
const TOKEN_METHOD_APPROVE = 'approve';
const TOKEN_METHOD_TRANSFER_FROM = 'transferfrom';

// The other transaction categories, which are also message keys in the UI.
const SEND_ETHER_ACTION_KEY = 'sentEther';
const DEPLOY_CONTRACT_ACTION_KEY = 'contractDeployment';
const CONTRACT_INTERACTION_KEY = 'contractInteraction';

// The message key of the error for calling an address with no contract.
const TRANSACTION_NO_CONTRACT_ERROR_KEY = 'transactionErrorNoContract';

export {
  TOKEN_METHOD_TRANSFER,
  TOKEN_METHOD_APPROVE,
  TOKEN_METHOD_TRANSFER_FROM,
  SEND_ETHER_ACTION_KEY,
  DEPLOY_CONTRACT_ACTION_KEY,
  CONTRACT_INTERACTION_KEY,
  TRANSACTION_NO_CONTRACT_ERROR_KEY,
  TRANSACTION_TYPE_CANCEL,
  TRANSACTION_TYPE_RETRY,
  TRANSACTION_TYPE_STANDARD,
  TRANSACTION_STATUS_UNAPPROVED,
  TRANSACTION_STATUS_APPROVED,
  TRANSACTION_STATUS_SIGNED,
  TRANSACTION_STATUS_CONFIRMED,
};
