import abi from 'human-standard-token-abi';
import log from 'loglevel';

import createMethodDecoder from '../../lib/abi-method-decoder';
import {
  TOKEN_METHOD_APPROVE,
  TOKEN_METHOD_TRANSFER,
  TOKEN_METHOD_TRANSFER_FROM,
  SEND_ETHER_ACTION_KEY,
  DEPLOY_CONTRACT_ACTION_KEY,
  CONTRACT_INTERACTION_KEY,
} from './enums';

const decodeTokenMethod = createMethodDecoder(abi);

/**
 * Returns a category for a transaction out of the following list: sentEther, transfer, approve,
 * transferfrom, contractDeployment, contractInteraction
 *
 * @param {object} query - An EthQuery for the selected network.
 * @param {object} txParams - The transaction parameters.
 * @returns {Promise<{ transactionCategory: string, getCodeResponse: string | null | undefined }>}
 * The category, and the getCode result for the recipient when it was fetched.
 */
export default async function determineTransactionCategory(query, txParams) {
  const { data, to } = txParams;
  const { name } = (data && decodeTokenMethod(data)) || {};
  const tokenMethodName = [
    TOKEN_METHOD_APPROVE,
    TOKEN_METHOD_TRANSFER,
    TOKEN_METHOD_TRANSFER_FROM,
  ].find((methodName) => methodName === name?.toLowerCase());

  let result;
  if (txParams.data && tokenMethodName) {
    result = tokenMethodName;
  } else if (txParams.data && !to) {
    result = DEPLOY_CONTRACT_ACTION_KEY;
  }

  let code;
  if (!result) {
    try {
      code = await query.getCode(to);
    } catch (e) {
      code = null;
      log.warn(e);
    }

    const codeIsEmpty = !code || code === '0x' || code === '0x0';

    result = codeIsEmpty ? SEND_ETHER_ACTION_KEY : CONTRACT_INTERACTION_KEY;
  }

  return { transactionCategory: result, getCodeResponse: code };
}
