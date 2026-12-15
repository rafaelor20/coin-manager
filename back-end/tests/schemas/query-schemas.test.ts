import { queryLimitSchema } from '@/schemas';

describe('queryLimitSchema', () => {
  it('should return no error if limit is not present', () => {
    const { error } = queryLimitSchema.validate({});

    expect(error).toBeUndefined();
  });

  it('should return no error if limit is a valid positive integer string', () => {
    const { error } = queryLimitSchema.validate({ limit: '5' });

    expect(error).toBeUndefined();
  });

  it('should return no error if limit is a valid positive integer number', () => {
    const { error } = queryLimitSchema.validate({ limit: 20 });

    expect(error).toBeUndefined();
  });

  describe('when limit is not valid', () => {
    it('should return error if limit is zero', () => {
      const { error } = queryLimitSchema.validate({ limit: '0' });

      expect(error).toBeDefined();
    });

    it('should return error if limit is negative', () => {
      const { error } = queryLimitSchema.validate({ limit: '-5' });

      expect(error).toBeDefined();
    });

    it('should return error if limit is not an integer', () => {
      const { error } = queryLimitSchema.validate({ limit: '2.5' });

      expect(error).toBeDefined();
    });

    it('should return error if limit is not a number', () => {
      const { error } = queryLimitSchema.validate({ limit: 'abc' });

      expect(error).toBeDefined();
    });

    it('should return error if limit is empty string', () => {
      const { error } = queryLimitSchema.validate({ limit: '' });

      expect(error).toBeDefined();
    });
  });
});
