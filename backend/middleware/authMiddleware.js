
const jwt = require("jsonwebtoken");
const db = require("../config/db");

const authMiddleware = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (
        !authHeader ||
        !authHeader.startsWith("Bearer ") ||
        !authHeader.split(" ")[1]
    ) {
        return res.status(401).json({
            status: "error",
            message: "لطفاً ابتدا وارد حساب کاربری خود شوید."
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const [users] = await db.query(
            "SELECT id, name, email, role FROM users WHERE id = ?",
            [decoded.id]
        );

        if (users.length === 0) {
            return res.status(401).json({
                status: "error",
                message: "حساب کاربری موردنظر وجود ندارد."
            });
        }

        req.user = users[0];

        next();

    } catch (error) {
        console.error("Authentication error:", error.message);

        return res.status(401).json({
            status: "error",
            message: "توکن نامعتبر یا منقضی شده است."
        });
    }
};

module.exports = authMiddleware;
