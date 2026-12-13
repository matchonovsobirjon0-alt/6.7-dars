const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const port = 3000;
const dataDirectory = path.join(__dirname, "data");
const options = { "Content-Type": "application/json; charset=utf-8" };

const sendJson = (response, statusCode, data) => {
  response.writeHead(statusCode, options);
  response.end(JSON.stringify(data));
};

const readCollection = (fileName) => {
  const filePath = path.join(dataDirectory, fileName);
  const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  const collection = Array.isArray(data) ? data : [data];

  return collection.map((item, index) => ({
    ...item,
    id: item.id || `legacy-${index + 1}`,
  }));
};

const writeCollection = (fileName, collection) => {
  const filePath = path.join(dataDirectory, fileName);
  fs.writeFileSync(filePath, JSON.stringify(collection, null, 2));
};

const readRequestBody = (request) =>
  new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;
    });

    request.on("error", reject);
    request.on("end", () => {
      try {
        const data = JSON.parse(body);
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          const error = new Error("Request body must be a JSON object");
          error.statusCode = 400;
          reject(error);
          return;
        }
        resolve(data);
      } catch (error) {
        error.statusCode = 400;
        reject(error);
      }
    });
  });

const collections = [
  {
    singular: "car",
    plural: "cars",
    fileName: "cars.json",
    fields: ["model", "year", "gearbox"],
  },
  {
    singular: "user",
    plural: "users",
    fileName: "users.json",
    fields: ["name", "age"],
  },
];

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;

  try {
    for (const collectionInfo of collections) {
      const { singular, plural, fileName, fields } = collectionInfo;

      if (request.method === "GET" && pathname === `/get_all_${plural}`) {
        return sendJson(response, 200, readCollection(fileName));
      }

      if (request.method === "POST" && pathname === `/add_${singular}`) {
        const body = await readRequestBody(request);
        const missingField = fields.find(
          (field) => !Object.prototype.hasOwnProperty.call(body, field),
        );

        if (missingField) {
          return sendJson(response, 400, {
            message: `Missing required field: ${missingField}`,
          });
        }

        const items = readCollection(fileName);
        const newItem = { id: randomUUID() };
        fields.forEach((field) => {
          newItem[field] = body[field];
        });
        items.push(newItem);
        writeCollection(fileName, items);

        return sendJson(response, 201, {
          message: `Created ${singular}`,
          [singular]: newItem,
        });
      }

      const itemRoute = pathname.match(
        new RegExp(`^/(get_one|update|delete)_${singular}/([^/]+)$`),
      );

      if (itemRoute) {
        const [, action, id] = itemRoute;
        const methodForAction = {
          get_one: "GET",
          update: "PUT",
          delete: "DELETE",
        };

        if (request.method !== methodForAction[action]) {
          continue;
        }

        const items = readCollection(fileName);
        const itemIndex = items.findIndex((item) => item.id === id);

        if (itemIndex === -1) {
          return sendJson(response, 404, {
            message: `${singular[0].toUpperCase()}${singular.slice(1)} not found`,
          });
        }

        if (action === "get_one") {
          return sendJson(response, 200, items[itemIndex]);
        }

        if (action === "update") {
          const body = await readRequestBody(request);
          fields.forEach((field) => {
            if (Object.prototype.hasOwnProperty.call(body, field)) {
              items[itemIndex][field] = body[field];
            }
          });
          writeCollection(fileName, items);

          return sendJson(response, 200, {
            message: `Updated ${singular}`,
            [singular]: items[itemIndex],
          });
        }

        items.splice(itemIndex, 1);
        writeCollection(fileName, items);
        return sendJson(response, 200, { message: `Deleted ${singular}` });
      }
    }

    return sendJson(response, 404, { message: "Route not found" });
  } catch (error) {
    console.error(error);
    return sendJson(response, error.statusCode || 500, {
      message: error.statusCode === 400 ? error.message : "Server error",
    });
  }
});

server.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
