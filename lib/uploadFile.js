import fetch from 'node-fetch';
import {FormData, Blob} from 'formdata-node';
import {fileTypeFromBuffer} from 'file-type';
/**
 * Upload epheremal file to file.io
 * `Expired in 1 day`
 * `100MB Max Filesize`
 * @param {Buffer} buffer File Buffer
 */
const fileIO = async (buffer) => {
  const {ext, mime} = await fileTypeFromBuffer(buffer) || {};
  const form = new FormData();
  const blob = new Blob([buffer], {type: mime});
  form.append('file', blob, 'tmp.' + ext);
  const res = await fetch('https://file.io/?expires=1d', { // 1 Day Expiry Date
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  const json = await res.json();
  if (!json.success) throw json;
  return json.link;
};

// FIX (#35): storage.restfulapi.my.id fue ELIMINADO — su dominio está en
// NXDOMAIN (verificado 2026-12-19), todo /tourl que caía en él esperaba 60s
// para fallar. file.io responde en vivo y queda como servicio único.

/**
 *
 * @param {Buffer} inp
 * @return {Promise<string>}
 */
export default async function(inp) {
  return await fileIO(inp)
}
