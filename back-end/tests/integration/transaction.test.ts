import { faker } from '@faker-js/faker';
import * as jwt from 'jsonwebtoken';
import httpStatus from 'http-status';
import supertest from 'supertest';
import { cleanDb, generateValidToken } from '../helpers';
import { createUser, createTransaction, generateTransactionBody } from '../factories';
import app, { init, close } from '@/app';

beforeAll(async () => {
  await init();
  await cleanDb();
});

beforeEach(async () => {
  await cleanDb();
});

afterAll(async () => {
  await close();
});

const server = supertest(app);

describe('GET /transactions/historic', () => {
  it('should respond with status 401 if no token is given', async () => {
    const response = await server.get('/transactions/historic');

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if given token is not valid', async () => {
    const token = faker.lorem.word();

    const response = await server.get('/transactions/historic').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if there is no session for given token', async () => {
    const userWithoutSession = await createUser();
    const token = jwt.sign({ userId: userWithoutSession.id }, process.env.JWT_SECRET);

    const response = await server.get('/transactions/historic').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  describe('when token is valid', () => {
    it('should respond with status 200 and return historic', async () => {
      const user = await createUser();
      const user2 = await createUser();
      const token = await generateValidToken(user);
      const token2 = await generateValidToken(user2);
      const transactionBody = generateTransactionBody();
      const transactionBody2 = generateTransactionBody();

      for (let i = 0; i < 10; i++) {
        await server.post('/transactions/store').set('Authorization', `Bearer ${token}`).send(transactionBody);
      }

      for (let i = 0; i < 10; i++) {
        await server.post('/transactions/store').set('Authorization', `Bearer ${token2}`).send(transactionBody2);
      }

      const response = await server.get('/transactions/historic').set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(httpStatus.OK);
      expect(response.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(Number),
            userId: user.id,
            description: expect.any(String),
            amount: expect.any(Number),
            entity: expect.any(String),
            createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/),
          }),
        ]),
      );
    });

    it('should limit returned transactions to 10 by default', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);

      for (let i = 0; i < 15; i++) {
        await createTransaction(user);
      }

      const response = await server.get('/transactions/historic').set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(httpStatus.OK);
      expect(response.body).toHaveLength(10);
    });

    it('should respect custom limit query parameter', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);

      for (let i = 0; i < 15; i++) {
        await createTransaction(user);
      }

      const smallerResponse = await server
        .get('/transactions/historic?limit=5')
        .set('Authorization', `Bearer ${token}`);
      expect(smallerResponse.status).toBe(httpStatus.OK);
      expect(smallerResponse.body).toHaveLength(5);

      const largerResponse = await server
        .get('/transactions/historic?limit=15')
        .set('Authorization', `Bearer ${token}`);
      expect(largerResponse.status).toBe(httpStatus.OK);
      expect(largerResponse.body).toHaveLength(15);
    });

    it('should respond with status 400 when limit query parameter is invalid', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);

      const invalidZero = await server.get('/transactions/historic?limit=0').set('Authorization', `Bearer ${token}`);
      expect(invalidZero.status).toBe(httpStatus.BAD_REQUEST);

      const invalidNegative = await server
        .get('/transactions/historic?limit=-5')
        .set('Authorization', `Bearer ${token}`);
      expect(invalidNegative.status).toBe(httpStatus.BAD_REQUEST);

      const invalidText = await server.get('/transactions/historic?limit=abc').set('Authorization', `Bearer ${token}`);
      expect(invalidText.status).toBe(httpStatus.BAD_REQUEST);
    });
  });
});

describe('POST /transactions/store', () => {
  it('should respond with status 401 if no token is given', async () => {
    const response = await server.post('/transactions/store');

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if given token is not valid', async () => {
    const token = faker.lorem.word();

    const response = await server.post('/transactions/store').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if there is no session for given token', async () => {
    const userWithoutSession = await createUser();
    const token = jwt.sign({ userId: userWithoutSession.id }, process.env.JWT_SECRET);

    const response = await server.post('/transactions/store').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  describe('when token is valid', () => {
    it('should respond with status 400 if amount is invalid', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);
      const transaction = generateTransactionBody();
      transaction.amount = undefined;
      const body = transaction;
      const response = await server.post('/transactions/store').set('Authorization', `Bearer ${token}`).send(body);

      expect(response.status).toBe(httpStatus.BAD_REQUEST);
    });

    it('should respond with status 400 if description is invalid', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);
      const transaction = generateTransactionBody();
      transaction.description = '';
      const body = transaction;
      const response = await server.post('/transactions/store').set('Authorization', `Bearer ${token}`).send(body);

      expect(response.status).toBe(httpStatus.BAD_REQUEST);
    });

    it('should respond with status 201 and create store', async () => {
      const user = await createUser();
      const token = await generateValidToken(user);
      const body = generateTransactionBody();
      const response = await server.post('/transactions/store').set('Authorization', `Bearer ${token}`).send(body);

      expect(response.status).toBe(httpStatus.CREATED);
      expect(response.body).toEqual({
        id: expect.any(Number),
        userId: user.id,
        description: body.description,
        amount: body.amount,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/),
        entity: body.entity,
      });
    });
  });
});

describe('DELETE /transactions/delete/:transactionId', () => {
  it('should respond with status 401 if no token is given', async () => {
    const response = await server.delete('/transactions/delete/1');

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if given token is not valid', async () => {
    const token = faker.lorem.word();

    const response = await server.delete('/transactions/delete/1').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 401 if there is no session for given token', async () => {
    const userWithoutSession = await createUser();
    const token = jwt.sign({ userId: userWithoutSession.id }, process.env.JWT_SECRET);
    const response = await server.delete('/transactions/delete/1').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.UNAUTHORIZED);
  });

  it('should respond with status 200 and delete transaction', async () => {
    const user = await createUser();
    const token = await generateValidToken(user);
    const transaction = await createTransaction(user);
    const storedTransaction = await server
      .post('/transactions/store')
      .set('Authorization', `Bearer ${token}`)
      .send({ description: transaction.description, amount: transaction.amount, entity: transaction.entity });
    const response = await server
      .delete(`/transactions/delete/${storedTransaction.body.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(httpStatus.OK);
  });
});
