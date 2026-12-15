import Joi from 'joi';

export const DEFAULT_QUERY_LIMIT = 10;

export const queryLimitSchema = Joi.object({
  limit: Joi.number().integer().positive().optional(),
});
