const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { MongoClient, ObjectId } = require("mongodb");
const { z } = require("zod");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const port = 8000;
const client = new MongoClient("mongodb://localhost:27017");
let db;

app.use(express.json());
const path = require("path");
app.use(express.static(path.join(__dirname)));

function emitProductsEvent(type, payload) {
  io.emit("products", { type, payload });
}

// Schemas
const ProductSchema = z.object({
  _id: z.string(),
  name: z.string(),
  about: z.string(),
  price: z.number().positive(),
  categoryIds: z.array(z.string()),
});
const CreateProductSchema = ProductSchema.omit({ _id: true });
const CategorySchema = z.object({
  _id: z.string(),
  name: z.string(),
});
const CreateCategorySchema = CategorySchema.omit({ _id: true });

app.post("/categories", async (req, res) => {
  const result = await CreateCategorySchema.safeParse(req.body);

  if (result.success) {
    const { name } = result.data;
    const ack = await db.collection("categories").insertOne({ name });
    res.send({ _id: ack.insertedId, name });
  } else {
    res.status(400).send(result);
  }
});

app.post("/products", async (req, res) => {
  const result = await CreateProductSchema.safeParse(req.body);

  if (result.success) {
    const { name, about, price, categoryIds } = result.data;
    const categoryObjectIds = categoryIds.map((id) => new ObjectId(id));

    const ack = await db
      .collection("products")
      .insertOne({ name, about, price, categoryIds: categoryObjectIds });

    const product = {
      _id: ack.insertedId,
      name,
      about,
      price,
      categoryIds: categoryObjectIds,
    };

    emitProductsEvent("created", product);
    res.status(201).send(product);
  } else {
    res.status(400).send(result);
  }
});

app.get("/products", async (req, res) => {
  const result = await db
    .collection("products")
    .aggregate([
      { $match: {} },
      {
        $lookup: {
          from: "categories",
          localField: "categoryIds",
          foreignField: "_id",
          as: "categories",
        },
      },
    ])
    .toArray();

  res.send(result);
});

app.get("/products/:id", async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).send({ message: "Invalid product id" });
  }

  const result = await db
    .collection("products")
    .aggregate([
      { $match: { _id: new ObjectId(id) } },
      {
        $lookup: {
          from: "categories",
          localField: "categoryIds",
          foreignField: "_id",
          as: "categories",
        },
      },
    ])
    .toArray();

  if (result.length === 0) {
    return res.status(404).send({ message: "Product not found" });
  }

  res.send(result[0]);
});

app.put("/products/:id", async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).send({ message: "Invalid product id" });
  }

  const parseResult = await CreateProductSchema.safeParse(req.body);

  if (!parseResult.success) {
    return res.status(400).send(parseResult);
  }

  const { name, about, price, categoryIds } = parseResult.data;
  const categoryObjectIds = categoryIds.map((categoryId) => new ObjectId(categoryId));

  const ack = await db.collection("products").updateOne(
    { _id: new ObjectId(id) },
    { $set: { name, about, price, categoryIds: categoryObjectIds } }
  );

  if (ack.matchedCount === 0) {
    return res.status(404).send({ message: "Product not found" });
  }

  const product = {
    _id: new ObjectId(id),
    name,
    about,
    price,
    categoryIds: categoryObjectIds,
  };

  emitProductsEvent("updated", product);
  res.send(product);
});

app.delete("/products/:id", async (req, res) => {
  const { id } = req.params;

  if (!ObjectId.isValid(id)) {
    return res.status(400).send({ message: "Invalid product id" });
  }

  const ack = await db.collection("products").deleteOne({ _id: new ObjectId(id) });

  if (ack.deletedCount === 0) {
    return res.status(404).send({ message: "Product not found" });
  }

  emitProductsEvent("deleted", { _id: id });
  res.status(204).send();
});

// Init mongodb client connection
client.connect().then(() => {
  db = client.db("myDB");
  server.listen(port, () => {
    console.log(`Listening on http://localhost:${port}`);
  });
});
