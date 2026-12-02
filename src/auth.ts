import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

export interface UsuarioAutenticado { id: number; rol: 'CLIENTE' | 'OPERADOR'; }

export function firmarToken(usuario: UsuarioAutenticado, secreto: string): string {
  return jwt.sign({ sub: usuario.id, rol: usuario.rol }, secreto, { expiresIn: '2h' });
}

/** Middleware: exige `Authorization: Bearer <token>` y deja el usuario en res.locals.usuario. */
export function autenticar(secreto: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const cabecera = req.header('Authorization') ?? '';
    const [esquema, token] = cabecera.split(' ');
    if (esquema !== 'Bearer' || !token) {
      res.status(401).json({ error: 'Token requerido' });
      return;
    }
    try {
      const datos = jwt.verify(token, secreto) as unknown as { sub: number; rol: UsuarioAutenticado['rol'] };
      res.locals.usuario = { id: Number(datos.sub), rol: datos.rol } as UsuarioAutenticado;
      next();
    } catch {
      res.status(401).json({ error: 'Token inválido o vencido' });
    }
  };
}
