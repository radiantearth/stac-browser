export class ApiError extends Error {

  /**
   * @param {number} status
   * @param {string} code
   * @param {string} description - English description
   * @param {Array|null} [text] - Key and parameters of the translated description for users
   */
  constructor(status, code, description, text = null) {
    super(description);
    this.status = status;
    this.code = code;
    this.text = text;
  }

  toJSON(description = this.message) {
    return { code: this.code, description };
  }

}

export const notFound = what => new ApiError(404, 'NotFound', `${what} not found`);
export const badRequest = description => new ApiError(400, 'BadRequest', description);
