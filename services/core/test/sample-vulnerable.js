const crypto = require("crypto");
const password = "hunter2";

app.get("/user", (req, res) => {
  const name = req.query.name;
  db.query("SELECT * FROM users WHERE name = '" + name + "'");
  document.getElementById("out").innerHTML = name;
  const h = crypto.createHash("md5").update(name).digest("hex");
});